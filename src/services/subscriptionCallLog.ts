/**
 * サブスクリプション枠（Claude CLI・Sign in with ChatGPT）の呼び出しごとの計測ログ。
 *
 * 実験中の機能のため、1回ごとの消費量を残して、先回り生成や全章一括生成が
 * 利用枠をどれだけ使うかを測れるようにしている。開発者ツールからは
 * window.__subscriptionCallLog（旧名 window.__cliCallLog）で参照できる。
 */

import type { AIRequest } from '../types/ai';

export interface SubscriptionCallRecord {
  at: string;
  provider: string;
  model: string;
  type: AIRequest['type'];
  purpose?: AIRequest['purpose'];
  promptChars: number;
  durationMs: number;
  inputTokens?: number;
  outputTokens?: number;
  /** 思考（推論）に使った出力トークン */
  thinkingTokens?: number;
  /** CLI が報告する API 換算額。サブスクでは請求されないが、呼び出しの重さの目安になる */
  costUsd?: number;
  /** 呼び出し開始時点の5時間枠・7日枠の消費率（0〜1）。Claude CLI のみ */
  fiveHourUtilization?: number;
  sevenDayUtilization?: number;
  rateLimitStatus?: string;
  ok: boolean;
  error?: string;
}

const MAX_LOG = 200;
const callLog: SubscriptionCallRecord[] = [];

/** 計測ログ（発生順） */
export const getSubscriptionCallLog = (): readonly SubscriptionCallRecord[] => callLog;

export function recordSubscriptionCall(entry: SubscriptionCallRecord): void {
  callLog.push(entry);
  if (callLog.length > MAX_LOG) callLog.shift();
  if (typeof window !== 'undefined') {
    const w = window as unknown as { __subscriptionCallLog?: SubscriptionCallRecord[]; __cliCallLog?: SubscriptionCallRecord[] };
    w.__subscriptionCallLog = callLog;
    w.__cliCallLog = callLog;
  }
  console.info('[サブスク枠の呼び出し]', entry);
}
