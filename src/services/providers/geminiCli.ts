import { AIModel, AIProvider } from '../../types/ai';

// Antigravity CLI（agy）経由で Google AI のサブスクリプション枠を使うモデル。
//
// agy が受け付けるモデル名（slug）は利用者のプランと CLI の版で変わり、公式にも一覧が載っていないため、
// 設定画面から `agy models` を実行して取得し、前回の結果を localStorage に残す。
// 取得前でも使えるよう、モデルを指定せず agy の既定に任せる「auto」を常に先頭に置く。
// 配列は AI_PROVIDERS から参照されるので、作り直さず中身だけ入れ替えること。
//
// 出力上限は agy に指定する手段が無く、公開もされていないため、表示と送信の目安として保守的な値を置く。
export const GEMINI_CLI_DEFAULT_MODEL = 'auto';
const MODELS_CACHE_KEY = 'gemini-cli-models';
const CONTEXT_WINDOW_ESTIMATE = 1000000;
const MAX_OUTPUT_TOKENS_ESTIMATE = 32000;

export interface GeminiCliModelInfo {
  slug: string;
  displayName: string;
}

const DEFAULT_MODEL: AIModel = {
  id: GEMINI_CLI_DEFAULT_MODEL,
  name: '自動（agy の既定のモデル）',
  description: 'モデルを指定せず、Antigravity CLI の設定どおりのモデルで実行します',
  contextWindow: CONTEXT_WINDOW_ESTIMATE,
  maxOutputTokens: MAX_OUTPUT_TOKENS_ESTIMATE,
  capabilities: ['テキスト'],
};

const toModel = ({ slug, displayName }: GeminiCliModelInfo): AIModel => ({
  id: slug,
  name: displayName,
  description: 'Antigravity CLI のサブスクリプション枠で実行します。上限値は公開されていないため目安です',
  contextWindow: CONTEXT_WINDOW_ESTIMATE,
  maxOutputTokens: MAX_OUTPUT_TOKENS_ESTIMATE,
  capabilities: ['テキスト'],
});

const isModelInfo = (m: unknown): m is GeminiCliModelInfo => {
  const item = m as Partial<GeminiCliModelInfo> | null;
  return typeof item?.slug === 'string' && typeof item?.displayName === 'string';
};

function loadCachedModels(): AIModel[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MODELS_CACHE_KEY) : null;
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(isModelInfo).map(toModel) : [];
  } catch {
    return [];
  }
}

const GEMINI_CLI_MODELS: AIModel[] = [DEFAULT_MODEL, ...loadCachedModels()];

/** 取得したモデル一覧で選択肢を置き換え（先頭の auto は残す）、次回起動用に保存する */
export function setGeminiCliModels(list: GeminiCliModelInfo[]): void {
  const models = list.filter((m) => m.slug !== GEMINI_CLI_DEFAULT_MODEL).map(toModel);
  GEMINI_CLI_MODELS.splice(0, GEMINI_CLI_MODELS.length, DEFAULT_MODEL, ...models);
  try {
    localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // 保存できなくても今回の選択肢には反映済み
  }
}

// Antigravity CLI プロバイダー定義（デスクトップ版専用・実験中）
export const geminiCliProvider: AIProvider = {
  id: 'gemini-cli',
  defaultModelId: GEMINI_CLI_DEFAULT_MODEL,
  name: 'Gemini（サブスクリプション）',
  requiresApiKey: false,
  subscription: 'cli',
  desktopOnly: true,
  description: 'インストール済みの Antigravity CLI（agy）をヘッドレスで呼び出し、Google AI Pro / Ultra などのプランの利用枠で生成します。事前にターミナルで agy を起動してログインしておく必要があります。デスクトップ版のみ。',
  recommendedUses: [
    'API キーを用意せずに Google AI のサブスクリプションで執筆したい場合',
  ],
  apiDocsUrl: 'https://antigravity.google/docs/cli/headless/',
  models: GEMINI_CLI_MODELS,
};
