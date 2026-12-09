/**
 * サブスクリプション枠の AI CLI（Claude Code・Antigravity CLI）経由で本文を生成する。
 *
 * Rust 側の cli_generate コマンド（src-tauri/src/cli_provider.rs）が CLI を子プロセスで起動し、
 * 標準出力の stream-json を1行ずつ Channel で流してくる。ここでは各行を解釈して
 * AIResponse に組み立てる。
 *
 * 実験中の機能のため、1回ごとの消費量（トークン量・API 換算額・5時間枠の消費率）を
 * 計測ログ（subscriptionCallLog）に残す。
 */

import { Channel, invoke } from '@tauri-apps/api/core';
import type { AIRequest, AIResponse } from '../types/ai';
import { recordSubscriptionCall } from './subscriptionCallLog';
import { setGeminiCliModels, type GeminiCliModelInfo } from './providers/geminiCli';

interface CliExit {
  exitCode: number | null;
  stderr: string;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});

/** Rust 側が返すエラー文字列を利用者向けの文言にする */
function describeInvokeError(error: unknown, timeoutMs: number): string {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
  if (message === 'cancelled') return '生成を中断しました';
  if (message === 'timeout') return `タイムアウトエラー: ${Math.round(timeoutMs / 1000)}秒以内に応答が完了しませんでした`;
  return message;
}

/** result 行の内容から失敗理由を組み立てる。ログイン切れ・利用上限は CLI がここに文言を入れてくる */
function describeResultError(result: Json): string {
  const text = typeof result.result === 'string' ? result.result.trim() : '';
  const subtype = typeof result.subtype === 'string' ? result.subtype : '';
  return `Claude CLI エラー: ${text || subtype || '不明なエラー'}`;
}

export async function callClaudeCli(
  request: AIRequest,
  options: { systemPrompt: string; maxOutputTokens: number },
): Promise<AIResponse> {
  if (request.image || request.audio) {
    return { content: '', error: 'サブスクリプション（CLI）経由では画像・音声の入力に対応していません。API キーのプロバイダーを選んでください' };
  }
  if (request.signal?.aborted) {
    return { content: '', error: '生成を中断しました' };
  }

  const requestId = crypto.randomUUID();
  const timeoutMs = request.timeout ?? 300000;
  const startedAt = Date.now();

  let content = '';
  let fallbackContent = '';
  let result: Json | undefined;
  let rateLimit: Json | undefined;
  let resolveResult: () => void = () => {};
  const resultReceived = new Promise<void>((resolve) => { resolveResult = resolve; });

  const channel = new Channel<string>();
  channel.onmessage = (line) => {
    let event: Json;
    try {
      event = obj(JSON.parse(line));
    } catch {
      return; // stream-json 以外の行（警告など）は無視する
    }
    switch (event.type) {
      case 'stream_event': {
        const inner = obj(event.event);
        const delta = obj(inner.delta);
        if (inner.type === 'content_block_delta' && delta.type === 'text_delta' && typeof delta.text === 'string') {
          content += delta.text;
          request.onStream?.(delta.text);
        }
        break;
      }
      case 'assistant': {
        // 部分メッセージが届かなかった場合に備え、確定したメッセージの text ブロックも控えておく
        const blocks = obj(event.message).content;
        if (Array.isArray(blocks)) {
          fallbackContent += blocks
            .map(obj)
            .filter((b) => b.type === 'text' && typeof b.text === 'string')
            .map((b) => b.text as string)
            .join('');
        }
        break;
      }
      case 'rate_limit_event':
        rateLimit = obj(event.rate_limit_info);
        break;
      case 'result':
        result = event;
        resolveResult();
        break;
    }
  };

  const onAbort = () => { void invoke('cli_cancel', { requestId }).catch(() => { /* 既に終了している */ }); };
  request.signal?.addEventListener('abort', onAbort, { once: true });

  let exit: CliExit | undefined;
  let invokeError: string | undefined;
  try {
    exit = await invoke<CliExit>('cli_generate', {
      args: {
        requestId,
        cli: 'claude',
        model: request.settings.model,
        systemPrompt: options.systemPrompt,
        prompt: request.prompt,
        timeoutMs,
        maxOutputTokens: options.maxOutputTokens,
      },
      onEvent: channel,
    });
    // コマンドの戻り値と Channel の最終行は別経路で届くため、result 行を少しだけ待つ
    await Promise.race([resultReceived, new Promise((r) => setTimeout(r, 1000))]);
  } catch (error) {
    invokeError = describeInvokeError(error, timeoutMs);
  } finally {
    request.signal?.removeEventListener('abort', onAbort);
  }

  const text = content || fallbackContent;
  const usage = obj(result?.usage);
  const unified = obj(rateLimit?.unifiedWindows);
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  // input_tokens はキャッシュに載らなかった分だけ。キャッシュの作成・読み込み分も入力として数える
  const inputParts = [usage.input_tokens, usage.cache_creation_input_tokens, usage.cache_read_input_tokens]
    .map(num)
    .filter((v): v is number => v !== undefined);
  const inputTokens = inputParts.length > 0 ? inputParts.reduce((a, b) => a + b, 0) : undefined;
  const outputTokens = num(usage.output_tokens);

  let error = invokeError;
  if (!error && result?.is_error === true) error = describeResultError(result);
  if (!error && !result) {
    const stderr = exit?.stderr.trim();
    error = `Claude CLI が結果を返しませんでした（終了コード ${exit?.exitCode ?? '不明'}）${stderr ? `: ${stderr.slice(0, 500)}` : ''}`;
  }

  recordSubscriptionCall({
    at: new Date(startedAt).toISOString(),
    provider: request.settings.provider,
    model: request.settings.model,
    type: request.type,
    purpose: request.purpose,
    promptChars: request.prompt.length + options.systemPrompt.length,
    durationMs: Date.now() - startedAt,
    inputTokens,
    outputTokens,
    thinkingTokens: num(obj(usage.output_tokens_details).thinking_tokens),
    costUsd: num(result?.total_cost_usd),
    fiveHourUtilization: num(obj(unified.five_hour).utilization),
    sevenDayUtilization: num(obj(unified.seven_day).utilization),
    rateLimitStatus: typeof rateLimit?.status === 'string' ? rateLimit.status : undefined,
    ok: !error,
    error,
  });

  const stopReason = typeof result?.stop_reason === 'string' ? result.stop_reason : undefined;
  return {
    content: text,
    error,
    rawFinishReason: stopReason,
    finishReason: stopReason === 'end_turn' || stopReason === 'stop_sequence' ? 'stop'
      : stopReason === 'max_tokens' ? 'length'
        : stopReason === 'refusal' ? 'blocked' : 'unknown',
    usage: inputTokens !== undefined || outputTokens !== undefined ? {
      promptTokens: inputTokens ?? 0,
      completionTokens: outputTokens ?? 0,
      totalTokens: (inputTokens ?? 0) + (outputTokens ?? 0),
    } : undefined,
  };
}

// ---------------------------------------------------------------------------
// Antigravity CLI（agy）
//
// 出力は公式の Headless mode に書かれた stream-json（init → step_update が複数 → result）。
// 本文の差分は agent_response の step_update.text_delta に入り、最後の result.response が確定した本文。
// イベントの包み方（{"type":"step_update","step_update":{...}} か平らな形か）は文書に例が無いため、両方を受け付ける。
// ---------------------------------------------------------------------------

/** 種類名と中身を取り出す。{"type":"x","x":{...}}・{"x":{...}}・{"type":"x",...平ら} のどれでも読む */
function unwrapAgyEvent(event: Json): { kind: string; body: Json } | undefined {
  const declared = typeof event.type === 'string' ? event.type : typeof event.event === 'string' ? event.event : undefined;
  const kinds = ['init', 'step_update', 'result'];
  const kind = declared ?? kinds.find((k) => event[k] && typeof event[k] === 'object');
  if (!kind) return undefined;
  const nested = event[kind];
  return { kind, body: nested && typeof nested === 'object' ? (nested as Json) : event };
}

const agyErrorText = (value: unknown): string => {
  if (typeof value === 'string') return value;
  const e = obj(value);
  return typeof e.message === 'string' ? e.message : '';
};

/** agy の失敗理由を利用者向けの文言にする。ログイン切れと利用枠切れは対処が決まっているので言い換える */
export function describeAgyError(raw: string): string {
  const text = raw.trim();
  if (/authentication required|not (?:signed|logged) in|unauthenticated|sign in|log ?in required/i.test(text)) {
    return 'Antigravity CLI にログインしていません。ターミナルで agy を起動し、Google アカウントでログインしてから、もう一度お試しください';
  }
  if (/quota|resource[_ ]exhausted|rate ?limit|usage limit|limit (?:reached|exceeded)/i.test(text)) {
    return `Google AI プランの利用枠の上限に達しました。AI設定の「利用状況を確認」で残りを確認するか、上限が戻るまで待つか、APIキーのプロバイダーに切り替えてください${text ? `（${text.slice(0, 200)}）` : ''}`;
  }
  return `Antigravity CLI エラー: ${text || '不明なエラー'}`;
}

export async function callGeminiCli(
  request: AIRequest,
  options: { systemPrompt: string },
): Promise<AIResponse> {
  if (request.image || request.audio) {
    return { content: '', error: 'サブスクリプション（CLI）経由では画像・音声の入力に対応していません。API キーのプロバイダーを選んでください' };
  }
  if (request.signal?.aborted) {
    return { content: '', error: '生成を中断しました' };
  }

  const requestId = crypto.randomUUID();
  const timeoutMs = request.timeout ?? 300000;
  const startedAt = Date.now();

  let streamed = '';
  let result: Json | undefined;
  let resolveResult: () => void = () => {};
  const resultReceived = new Promise<void>((resolve) => { resolveResult = resolve; });

  const channel = new Channel<string>();
  channel.onmessage = (line) => {
    let parsed: Json;
    try {
      parsed = obj(JSON.parse(line));
    } catch {
      return; // stream-json 以外の行（警告など）は無視する
    }
    const event = unwrapAgyEvent(parsed);
    if (!event) return;
    if (event.kind === 'step_update') {
      const { body } = event;
      // ツールやチェックポイントの手順は本文ではないので流さない
      if ((body.step_type === undefined || body.step_type === 'agent_response') && typeof body.text_delta === 'string' && body.text_delta) {
        streamed += body.text_delta;
        request.onStream?.(body.text_delta);
      }
    } else if (event.kind === 'result') {
      result = event.body;
      resolveResult();
    }
  };

  const onAbort = () => { void invoke('cli_cancel', { requestId }).catch(() => { /* 既に終了している */ }); };
  request.signal?.addEventListener('abort', onAbort, { once: true });

  let exit: CliExit | undefined;
  let invokeError: string | undefined;
  try {
    exit = await invoke<CliExit>('cli_generate', {
      args: {
        requestId,
        cli: 'agy',
        model: request.settings.model,
        systemPrompt: options.systemPrompt,
        prompt: request.prompt,
        timeoutMs,
        maxOutputTokens: null,
      },
      onEvent: channel,
    });
    await Promise.race([resultReceived, new Promise((r) => setTimeout(r, 1000))]);
  } catch (error) {
    const message = describeInvokeError(error, timeoutMs);
    invokeError = message === '生成を中断しました' || message.startsWith('タイムアウトエラー') || message.includes('agy コマンドが見つかりません')
      ? message
      : describeAgyError(message);
  } finally {
    request.signal?.removeEventListener('abort', onAbort);
  }

  const status = typeof result?.status === 'string' ? result.status : undefined;
  // result.response が確定した本文。届かなかったときだけ流れてきた差分を使う
  const text = typeof result?.response === 'string' && result.response ? result.response : streamed;
  const usage = obj(result?.usage);
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  const inputTokens = num(usage.input_tokens);
  const outputTokens = num(usage.output_tokens);

  let error = invokeError;
  if (!error && result && status !== 'SUCCESS') {
    error = status === 'CANCELED' || status === 'INTERRUPTED'
      ? '生成を中断しました'
      : describeAgyError(agyErrorText(result.error) || `状態 ${status ?? '不明'}`);
  }
  if (!error && !result) {
    const stderr = exit?.stderr.trim() ?? '';
    error = stderr
      ? describeAgyError(stderr.slice(0, 500))
      : `Antigravity CLI が結果を返しませんでした（終了コード ${exit?.exitCode ?? '不明'}）`;
  }

  recordSubscriptionCall({
    at: new Date(startedAt).toISOString(),
    provider: request.settings.provider,
    model: request.settings.model,
    type: request.type,
    purpose: request.purpose,
    promptChars: request.prompt.length + options.systemPrompt.length,
    durationMs: Date.now() - startedAt,
    inputTokens,
    outputTokens,
    thinkingTokens: num(usage.thinking_tokens),
    ok: !error,
    error,
  });

  return {
    content: text,
    error,
    rawFinishReason: status,
    finishReason: status === 'SUCCESS' ? 'stop' : 'unknown',
    usage: inputTokens !== undefined || outputTokens !== undefined ? {
      promptTokens: inputTokens ?? 0,
      completionTokens: outputTokens ?? 0,
      totalTokens: (inputTokens ?? 0) + (outputTokens ?? 0),
    } : undefined,
  };
}

interface CliAuxOutput {
  stdout: string;
  exitCode: number | null;
  stderr: string;
}

const AGY_SLUG = /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]*$/;
const HEADER_WORDS = new Set(['available', 'models', 'model', 'name', 'id', 'slug']);

/**
 * `agy models` の出力からモデル名を拾う。出力形式は公式に載っていないため、
 * JSON（配列、または models 配列を持つオブジェクト）を先に試し、だめなら1行1モデルの表として読む。
 */
export function parseAgyModels(stdout: string): GeminiCliModelInfo[] {
  const seen = new Set<string>();
  const out: GeminiCliModelInfo[] = [];
  const add = (slug: string, displayName?: string) => {
    if (!AGY_SLUG.test(slug) || slug.length > 128 || !/[a-z]/i.test(slug) || seen.has(slug)) return;
    if (HEADER_WORDS.has(slug.toLowerCase())) return;
    seen.add(slug);
    out.push({ slug, displayName: displayName?.trim() || slug });
  };

  try {
    const parsed: unknown = JSON.parse(stdout);
    const list = Array.isArray(parsed) ? parsed : obj(parsed).models;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item === 'string') add(item);
        else {
          const m = obj(item);
          const slug = [m.slug, m.id, m.name].find((v): v is string => typeof v === 'string');
          const name = [m.displayName, m.display_name, m.label, m.name].find((v): v is string => typeof v === 'string' && v !== slug);
          if (slug) add(slug, name);
        }
      }
      return out;
    }
  } catch {
    // 表形式として読む
  }

  for (const rawLine of stdout.split(/\r?\n/)) {
    // 箇条書きの記号は後ろに空白があるときだけ外す（--option のような行を名前として拾わない）
    const line = rawLine.trim().replace(/^[*•>+|-]\s+/, '').trim();
    if (!line || /:$/.test(line)) continue;
    const [first, ...rest] = line.split(/\s+/);
    if (first.endsWith(':')) continue;
    const name = rest.join(' ').replace(/^[-–—|:]+\s*/, '').replace(/\s*\|\s*$/, '');
    add(first, name);
  }
  return out;
}

/** `agy models` を実行して、設定画面の選択肢を更新する */
export async function refreshGeminiCliModels(): Promise<GeminiCliModelInfo[]> {
  let output: CliAuxOutput;
  try {
    output = await invoke<CliAuxOutput>('cli_aux', { cli: 'agy', kind: 'models' });
  } catch (error) {
    throw new Error(describeInvokeError(error, 30000));
  }
  const models = parseAgyModels(output.stdout);
  if (models.length === 0) {
    const detail = (output.stderr || output.stdout).trim().slice(0, 300);
    throw new Error(output.exitCode === 0
      ? `agy models の出力からモデルを読み取れませんでした${detail ? `: ${detail}` : ''}`
      : describeAgyError(detail || `終了コード ${output.exitCode ?? '不明'}`));
  }
  setGeminiCliModels(models);
  return models;
}

/** `agy usage --json` を実行して、利用枠の状況を表示用の文字列で返す */
export async function getGeminiCliUsage(): Promise<string> {
  let output: CliAuxOutput;
  try {
    output = await invoke<CliAuxOutput>('cli_aux', { cli: 'agy', kind: 'usage' });
  } catch (error) {
    throw new Error(describeInvokeError(error, 30000));
  }
  if (output.exitCode !== 0) {
    throw new Error(describeAgyError((output.stderr || output.stdout).trim().slice(0, 300) || `終了コード ${output.exitCode ?? '不明'}`));
  }
  try {
    return JSON.stringify(JSON.parse(output.stdout), null, 2);
  } catch {
    return output.stdout.trim();
  }
}
