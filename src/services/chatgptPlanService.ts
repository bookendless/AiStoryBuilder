/**
 * ChatGPT プランの利用枠（Sign in with ChatGPT）で本文を生成する。
 *
 * ログイン・トークン保管・API 呼び出しは Rust 側（src-tauri/src/chatgpt_plan.rs）が行い、
 * ここにはトークンが来ない。ここでは Responses API のストリームイベントを解釈して AIResponse に組み立てる。
 *
 * 公式ドキュメント: https://developers.openai.com/siwc/token-sharing-open-source
 * - 生成が成功したとみなすのは response.completed を受け取ったときだけ
 * - 利用枠の上限（429）・対象外のプラン（403）は同じリクエストを繰り返さない
 */

import { Channel, invoke } from '@tauri-apps/api/core';
import type { AIRequest, AIResponse } from '../types/ai';
import { setChatGptPlanModels, type ChatGptPlanModelInfo } from './providers/chatgptPlan';
import { recordSubscriptionCall } from './subscriptionCallLog';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

export const CHATGPT_SIGNIN_REQUIRED_MESSAGE =
  'ChatGPT へのログインが必要です。AI設定の「Continue with ChatGPT」からログインしてください';

export interface ChatGptPlanStatus {
  signedIn: boolean;
  email?: string | null;
}

export interface ChatGptSignInResult {
  email?: string | null;
  /** この端末で初めてのログインか。初回だけ利用枠の説明を出す */
  firstSignIn: boolean;
}

interface ApiError {
  status?: number;
  code?: string;
  message: string;
}

/** Rust 側のエラー文字列（signin_required / cancelled / timeout / http:<status>:<body> など）を分解する */
function parseRustError(error: unknown): ApiError {
  const raw = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
  const http = /^http:(\d+):([\s\S]*)$/.exec(raw);
  if (!http) return { code: raw, message: raw };
  const status = Number(http[1]);
  let body: Json = {};
  try {
    body = obj(JSON.parse(http[2]));
  } catch {
    // 本文が JSON でなければそのまま文言にする
  }
  const err = obj(body.error);
  return {
    status,
    code: str(err.code) ?? str(body.code),
    message: str(err.message) ?? str(body.message) ?? http[2].slice(0, 300),
  };
}

/** 利用者向けの文言にする。コードは公式の「Errors and recovery」に合わせている */
function describeError(error: ApiError, timeoutMs?: number): string {
  switch (error.code) {
    case 'signin_required':
      return CHATGPT_SIGNIN_REQUIRED_MESSAGE;
    case 'cancelled':
      return '生成を中断しました';
    case 'timeout':
      return `タイムアウトエラー: ${Math.round((timeoutMs ?? 0) / 1000)}秒以内に応答が完了しませんでした`;
    case 'subscription_sharing_usage_limit_exceeded':
      return 'ChatGPT プランの利用枠の上限に達しました。ChatGPT の設定（Manage usage）で上限と残りを確認してください';
    case 'subscription_sharing_usage_unavailable':
      return '現在 ChatGPT プランの利用枠を使えません。しばらく待ってから再度お試しください';
    case 'subscription_sharing_user_not_eligible':
      return 'このアカウントのプランでは利用できません（ChatGPT Plus または Pro が必要です）';
    case 'subscription_sharing_unsupported_capability':
      return `このモデルまたは設定は ChatGPT プランでは使えません: ${error.message}`;
  }
  if (error.status === 401) return CHATGPT_SIGNIN_REQUIRED_MESSAGE;
  if (error.status) return `ChatGPT エラー（${error.status}）: ${error.message}`;
  return error.message;
}

export async function getChatGptPlanStatus(): Promise<ChatGptPlanStatus> {
  return invoke<ChatGptPlanStatus>('chatgpt_status');
}

/** ブラウザでログインを始める。cancel でログイン待ちを打ち切れる */
export function startChatGptSignIn(): { result: Promise<ChatGptSignInResult>; cancel: () => void } {
  const requestId = crypto.randomUUID();
  const result = invoke<ChatGptSignInResult>('chatgpt_sign_in', { requestId }).catch((error: unknown) => {
    const parsed = parseRustError(error);
    if (parsed.code === 'cancelled') throw new Error('ログインを中止しました');
    if (parsed.code === 'timeout') {
      throw new Error('ログインが5分以内に完了しなかったため中止しました。ブラウザにエラーが表示されてアプリに戻らなかった場合は、「端末の登録をリセット」を押してからもう一度ログインしてください');
    }
    if (parsed.code?.startsWith('denied:')) throw new Error('ログインが完了しませんでした（ブラウザ側で拒否または中止されました）');
    throw new Error(describeError(parsed));
  });
  const cancel = () => { void invoke('chatgpt_cancel', { requestId }).catch(() => { /* 既に終了している */ }); };
  return { result, cancel };
}

export interface ChatGptSignOutResult {
  /** サーバー側でログイン情報の失効を確認できたか。false なら失効を確認できないまま端末から消している */
  revoked: boolean;
}

/** 実行中の生成を止め、ログイン情報をサーバー側で失効させてから端末から消す */
export async function signOutChatGpt(): Promise<ChatGptSignOutResult> {
  return invoke<ChatGptSignOutResult>('chatgpt_sign_out');
}

/** ログアウトに加えて、この端末の登録（client_id）を忘れる。次回のログインは初回と同じ手順になる */
export async function resetChatGptRegistration(): Promise<ChatGptSignOutResult> {
  return invoke<ChatGptSignOutResult>('chatgpt_reset_registration');
}

export async function openChatGptManageUsage(): Promise<void> {
  await invoke('chatgpt_open_manage_usage');
}

/** 使えるモデルを取得し、設定画面の選択肢を更新する */
export async function refreshChatGptPlanModels(): Promise<ChatGptPlanModelInfo[]> {
  try {
    const models = await invoke<ChatGptPlanModelInfo[]>('chatgpt_list_models');
    setChatGptPlanModels(models);
    return models;
  } catch (error) {
    throw new Error(describeError(parseRustError(error)));
  }
}

/**
 * max_output_tokens を受け付けないと分かったモデル。
 * temperature はプラン利用では使えないと公式に明記されている（Preview limitations）ため最初から送らない。
 * max_output_tokens は対応可否の記載がないため、拒否されたら外して送り直し、以後は送らない。
 */
const modelsWithoutOptionalParams = new Set<string>();

const rejectsOptionalParams = (error: ApiError) =>
  error.status === 400 && (
    error.code === 'subscription_sharing_unsupported_capability' ||
    error.code === 'unsupported_parameter' ||
    /max_output_tokens/.test(error.message)
  );

interface StreamOutcome {
  content: string;
  completed: boolean;
  incompleteReason?: string;
  failure?: ApiError;
  usage?: Json;
  invokeError?: ApiError;
}

async function streamOnce(
  request: AIRequest,
  options: { systemPrompt: string; maxOutputTokens: number },
  withOptionalParams: boolean,
  timeoutMs: number,
): Promise<StreamOutcome> {
  const requestId = crypto.randomUUID();
  const outcome: StreamOutcome = { content: '', completed: false };
  if (request.signal?.aborted) {
    outcome.invokeError = parseRustError('cancelled');
    return outcome;
  }
  let resolveTerminal: () => void = () => {};
  const terminal = new Promise<void>((resolve) => { resolveTerminal = resolve; });

  const channel = new Channel<string>();
  channel.onmessage = (data) => {
    let event: Json;
    try {
      event = obj(JSON.parse(data));
    } catch {
      return;
    }
    const response = obj(event.response);
    switch (event.type) {
      case 'response.output_text.delta':
        if (typeof event.delta === 'string') {
          outcome.content += event.delta;
          request.onStream?.(event.delta);
        }
        break;
      case 'response.completed':
        outcome.completed = true;
        outcome.usage = obj(response.usage);
        resolveTerminal();
        break;
      case 'response.incomplete':
        outcome.incompleteReason = str(obj(response.incomplete_details).reason) ?? 'incomplete';
        outcome.usage = obj(response.usage);
        resolveTerminal();
        break;
      case 'response.failed': {
        const err = obj(response.error);
        outcome.failure = { code: str(err.code), message: str(err.message) ?? '生成に失敗しました' };
        resolveTerminal();
        break;
      }
      case 'error':
        outcome.failure = { code: str(event.code), message: str(event.message) ?? '生成に失敗しました' };
        resolveTerminal();
        break;
    }
  };

  const onAbort = () => { void invoke('chatgpt_cancel', { requestId }).catch(() => { /* 既に終了している */ }); };
  request.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await invoke('chatgpt_generate', {
      args: {
        requestId,
        model: request.settings.model,
        instructions: options.systemPrompt,
        input: request.prompt,
        timeoutMs,
        temperature: null,
        maxOutputTokens: withOptionalParams ? options.maxOutputTokens : null,
      },
      onEvent: channel,
    });
    // コマンドの戻り値と Channel の最終イベントは別経路で届くため、終端イベントを少しだけ待つ
    await Promise.race([terminal, new Promise((r) => setTimeout(r, 1000))]);
  } catch (error) {
    outcome.invokeError = parseRustError(error);
  } finally {
    request.signal?.removeEventListener('abort', onAbort);
  }
  return outcome;
}

export async function callChatGptPlan(
  request: AIRequest,
  options: { systemPrompt: string; maxOutputTokens: number },
): Promise<AIResponse> {
  if (request.image || request.audio) {
    return { content: '', error: 'ChatGPT プラン経由では画像・音声の入力に対応していません。API キーのプロバイダーを選んでください' };
  }
  if (request.signal?.aborted) {
    return { content: '', error: '生成を中断しました' };
  }
  if (!request.settings.model) {
    return { content: '', error: 'モデルが選ばれていません。AI設定で ChatGPT にログインし、モデルを選んでください' };
  }

  const timeoutMs = request.timeout ?? 300000;
  const startedAt = Date.now();
  const model = request.settings.model;

  let outcome = await streamOnce(request, options, !modelsWithoutOptionalParams.has(model), timeoutMs);
  // 拒否されたリクエストは生成していないので、外して送り直しても利用枠を二重に使わない
  const rejected = outcome.invokeError ?? outcome.failure;
  if (rejected && !outcome.content && !modelsWithoutOptionalParams.has(model) && rejectsOptionalParams(rejected)) {
    modelsWithoutOptionalParams.add(model);
    // 拒否が届く間に中断されていたら送り直さない（中断済みの signal には abort が二度と来ず、止められないまま利用枠を使う）
    if (!request.signal?.aborted) {
      outcome = await streamOnce(request, options, false, timeoutMs);
    }
  }

  let error: string | undefined;
  let finishReason: AIResponse['finishReason'] = 'unknown';
  if (outcome.invokeError) {
    error = describeError(outcome.invokeError, timeoutMs);
  } else if (outcome.failure) {
    error = describeError(outcome.failure, timeoutMs);
  } else if (outcome.completed) {
    finishReason = 'stop';
  } else if (outcome.incompleteReason) {
    finishReason = outcome.incompleteReason === 'max_output_tokens' ? 'length'
      : outcome.incompleteReason === 'content_filter' ? 'blocked' : 'unknown';
  } else {
    error = 'ChatGPT の応答が完了しないまま終了しました。もう一度お試しください';
  }

  const usage = outcome.usage ?? {};
  const inputTokens = num(usage.input_tokens);
  const outputTokens = num(usage.output_tokens);
  recordSubscriptionCall({
    at: new Date(startedAt).toISOString(),
    provider: request.settings.provider,
    model,
    type: request.type,
    purpose: request.purpose,
    promptChars: request.prompt.length + options.systemPrompt.length,
    durationMs: Date.now() - startedAt,
    inputTokens,
    outputTokens,
    thinkingTokens: num(obj(usage.output_tokens_details).reasoning_tokens),
    ok: !error,
    error,
  });

  return {
    content: outcome.content,
    error,
    finishReason,
    rawFinishReason: outcome.completed ? 'completed' : outcome.incompleteReason,
    usage: inputTokens !== undefined || outputTokens !== undefined ? {
      promptTokens: inputTokens ?? 0,
      completionTokens: outputTokens ?? 0,
      totalTokens: (inputTokens ?? 0) + (outputTokens ?? 0),
    } : undefined,
  };
}
