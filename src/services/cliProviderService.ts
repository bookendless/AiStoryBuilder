/**
 * サブスクリプション枠の AI CLI（現状は Claude Code）経由で本文を生成する。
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
