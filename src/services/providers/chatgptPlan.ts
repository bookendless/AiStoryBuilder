import { AIModel, AIProvider } from '../../types/ai';

// ChatGPT プラン（Sign in with ChatGPT）で使えるモデル。
//
// 使えるモデルは利用者のプランと時期で変わるため、ログイン後に /v1/models から取得し、
// 前回の結果を localStorage に残しておく（起動直後の設定画面でも選択肢を出すため）。
// 配列は AI_PROVIDERS から参照されるので、作り直さず中身だけ入れ替えること。
//
// コンテキスト長と出力上限は公開されていないため、表示と送信の目安として保守的な値を置く。
const MODELS_CACHE_KEY = 'chatgpt-plan-models';
const CONTEXT_WINDOW_ESTIMATE = 128000;
const MAX_OUTPUT_TOKENS_ESTIMATE = 32000;

export interface ChatGptPlanModelInfo {
  slug: string;
  displayName: string;
}

const toModel = ({ slug, displayName }: ChatGptPlanModelInfo): AIModel => ({
  id: slug,
  name: displayName,
  description: 'ChatGPT プランの利用枠で実行します。上限値は公開されていないため目安です',
  contextWindow: CONTEXT_WINDOW_ESTIMATE,
  maxOutputTokens: MAX_OUTPUT_TOKENS_ESTIMATE,
  capabilities: ['テキスト'],
});

function loadCachedModels(): AIModel[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MODELS_CACHE_KEY) : null;
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((m: unknown): m is ChatGptPlanModelInfo => {
        const item = m as Partial<ChatGptPlanModelInfo> | null;
        return typeof item?.slug === 'string' && typeof item?.displayName === 'string';
      })
      .map(toModel);
  } catch {
    return [];
  }
}

const CHATGPT_PLAN_MODELS: AIModel[] = loadCachedModels();

/** 取得したモデル一覧で選択肢を置き換え、次回起動用に保存する */
export function setChatGptPlanModels(list: ChatGptPlanModelInfo[]): void {
  CHATGPT_PLAN_MODELS.splice(0, CHATGPT_PLAN_MODELS.length, ...list.map(toModel));
  try {
    localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // 保存できなくても今回の選択肢には反映済み
  }
}

// ChatGPT プランのプロバイダー定義（デスクトップ版専用・実験中）
export const chatgptPlanProvider: AIProvider = {
  id: 'chatgpt-plan',
  name: 'ChatGPT（サブスクリプション）',
  requiresApiKey: false,
  subscription: 'chatgpt',
  desktopOnly: true,
  description: 'ChatGPT アカウントでログインし、Plus / Pro プランの利用枠で生成します（OpenAI 公式の Sign in with ChatGPT）。API キーは不要です。デスクトップ版のみ。',
  recommendedUses: [
    'API キーを用意せずに ChatGPT のサブスクリプションで執筆したい場合',
  ],
  models: CHATGPT_PLAN_MODELS,
};
