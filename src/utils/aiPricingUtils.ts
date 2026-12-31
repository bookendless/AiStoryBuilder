/**
 * AI利用コスト概算ユーティリティ（純粋関数）
 *
 * 各モデルの概算単価（USD / 100万トークン）をもとに、トークン使用量から
 * おおよその料金を推定する。単価はあくまで目安であり、実際の請求額は
 * 各プロバイダーの料金体系・為替・キャンペーン等により変動する。
 */

import { isSubscriptionProvider } from '../services/providers';

export interface ModelPrice {
  /** 入力（プロンプト）100万トークンあたりのUSD */
  input: number;
  /** 出力（生成）100万トークンあたりのUSD */
  output: number;
}

export type AIProvider = 'openai' | 'claude' | 'gemini' | 'grok' | 'local';

/**
 * モデルIDのパターン（前方一致・部分一致）と概算単価の対応。
 * 上から順に最初にマッチしたものを採用するため、より限定的なパターンを先に置く。
 * 単価は目安（2026年12月31日時点。公式ドキュメントで確認できたものは実額、それ以外は想定値）。
 */
const PRICE_TABLE: Record<AIProvider, Array<{ match: (model: string) => boolean; price: ModelPrice }>> = {
  openai: [
    // gpt-6.2 / 6.1 系は公式のモデル個別ページの実額
    { match: m => m.includes('gpt-6.3-astra') || m.includes('gpt-6.2-astra'), price: { input: 8, output: 40 } },
    { match: m => m.includes('gpt-6.2-sol') || m.includes('gpt-6.1-sol'), price: { input: 2, output: 10 } },
    { match: m => m.includes('gpt-6.1-terra'), price: { input: 1, output: 5 } },
    // gpt-6 系は公式ドキュメントの実額
    { match: m => m.includes('gpt-6-astra'), price: { input: 10, output: 50 } },
    { match: m => m.includes('gpt-6-sol'), price: { input: 2, output: 10 } },
    { match: m => m.includes('gpt-6-luna'), price: { input: 0.1, output: 0.5 } },
    // gpt-5.4-mini / nano は公式ドキュメントの実額。汎用の mini / nano 行より先に置く
    { match: m => m.includes('gpt-5.4-nano'), price: { input: 0.2, output: 1.25 } },
    { match: m => m.includes('gpt-5.4-mini'), price: { input: 0.75, output: 4.5 } },
    { match: m => m.includes('nano'), price: { input: 0.05, output: 0.4 } },
    { match: m => m.includes('mini'), price: { input: 0.25, output: 2 } },
    { match: m => m.includes('gpt-5.6-sol'), price: { input: 5, output: 30 } },
    { match: m => m.includes('gpt-5.6-terra'), price: { input: 2.5, output: 15 } },
    { match: m => m.includes('gpt-5.6-luna'), price: { input: 1, output: 6 } },
    { match: m => m.includes('gpt-5.5'), price: { input: 5, output: 30 } },
    { match: m => m.includes('gpt-5.4'), price: { input: 2.5, output: 15 } },
    { match: m => m.startsWith('gpt-5'), price: { input: 1.25, output: 10 } },
    { match: m => m.startsWith('o3') || m.startsWith('o4'), price: { input: 2, output: 8 } },
    { match: m => m.includes('gpt-4o'), price: { input: 2.5, output: 10 } },
  ],
  claude: [
    // 5.2 世代は値下げされた。汎用の fable / mythos 行より先に置く
    { match: m => m.includes('fable-5-2') || m.includes('mythos-5-2'), price: { input: 8, output: 40 } },
    { match: m => m.includes('fable') || m.includes('mythos'), price: { input: 10, output: 50 } },
    // Haiku 5.5 は入力10万トークンまでの単価（超えると $0.50/$2.50）
    { match: m => m.includes('haiku-5-5'), price: { input: 0.1, output: 0.5 } },
    { match: m => m.includes('haiku'), price: { input: 1, output: 5 } },
    // sonnet-5 系 / opus-5-6 / opus-5-5 は旧世代より安い。汎用の sonnet / opus 行より先に置く
    { match: m => m.includes('sonnet-5'), price: { input: 2, output: 10 } },
    { match: m => m.includes('sonnet'), price: { input: 3, output: 15 } },
    { match: m => m.includes('opus-5-6') || m.includes('opus-5-5'), price: { input: 4, output: 20 } },
    { match: m => m.includes('opus'), price: { input: 5, output: 25 } },
  ],
  // Gemini API 料金ページの実額（有料枠・標準）。3.8 / 3.6 Flash は2027年1月1日からの単価
  gemini: [
    { match: m => m.includes('gemini-4-carbon') || m.includes('gemini-4-argon'), price: { input: 4, output: 20 } },
    { match: m => m.includes('gemini-4-neon'), price: { input: 3, output: 15 } },
    { match: m => m.includes('gemini-helium') || m.includes('gemini-4-hydrogen'), price: { input: 1.5, output: 7.5 } },
    { match: m => m.includes('3.8-flash') || m.includes('3.6-flash') || m.includes('3.7-flash'), price: { input: 1.5, output: 7.5 } },
    { match: m => m.includes('3.5-flash-lite'), price: { input: 0.3, output: 2.5 } },
    { match: m => m.includes('3.1-flash-lite'), price: { input: 0.25, output: 1.5 } },
    { match: m => m.includes('3-flash-preview'), price: { input: 0.5, output: 3 } },
    { match: m => m.includes('flash-lite'), price: { input: 0.1, output: 0.4 } },
    { match: m => m.includes('flash'), price: { input: 0.3, output: 2.5 } },
    { match: m => m.includes('3.1-pro'), price: { input: 2, output: 12 } },
    { match: m => m.includes('pro'), price: { input: 1.25, output: 10 } },
  ],
  grok: [
    { match: m => m.includes('grok-4.7') || m.includes('grok-4.6') || m.includes('grok-4.5'), price: { input: 2, output: 6 } },
    { match: () => true, price: { input: 1.25, output: 2.5 } },
  ],
  local: [
    { match: () => true, price: { input: 0, output: 0 } },
  ],
};

/** プロバイダー別のデフォルト単価（テーブルにマッチしない場合のフォールバック） */
const DEFAULT_PRICE: Record<AIProvider, ModelPrice> = {
  openai: { input: 1, output: 8 },
  claude: { input: 3, output: 15 },
  gemini: { input: 0.3, output: 2.5 },
  grok: { input: 1.25, output: 2.5 },
  local: { input: 0, output: 0 },
};

/** 指定プロバイダー・モデルの概算単価を返す */
export function getModelPrice(provider: string, model: string): ModelPrice {
  // サブスクリプション枠は従量課金されないため 0 として集計する。
  // 未登録扱いにすると下のフォールバックで OpenAI の単価が付き、架空の料金が表示される
  if (isSubscriptionProvider(provider)) return { input: 0, output: 0 };
  const key = (provider as AIProvider) in PRICE_TABLE ? (provider as AIProvider) : null;
  if (!key) return DEFAULT_PRICE.openai;
  // モデルIDの表記ゆれ（大文字混じり等）を吸収するため小文字化して照合
  const normalized = model.toLowerCase();
  const entry = PRICE_TABLE[key].find(e => e.match(normalized));
  return entry ? entry.price : DEFAULT_PRICE[key];
}

/**
 * トークン使用量から概算コスト（USD）を計算する
 */
export function estimateCost(
  provider: string,
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const price = getModelPrice(provider, model);
  return (promptTokens / 1_000_000) * price.input + (completionTokens / 1_000_000) * price.output;
}

/** USDを表示用文字列に整形（極小額は $0.001 未満をまとめる） */
export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.001) return '< $0.001';
  if (amount < 1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}
