import { openaiProvider } from './openai';
import { claudeProvider } from './claude';
import { geminiProvider } from './gemini';
import { grokProvider } from './grok';
import { localProvider } from './local';
import { claudeCliProvider } from './claudeCli';
import { chatgptPlanProvider } from './chatgptPlan';
import { geminiCliProvider } from './geminiCli';
export { resolveRetiredModel } from './retiredModels';
import { isTauriEnvironment } from '../../utils/platformUtils';
import { AIModel, AIProvider, AISettings } from '../../types/ai';

// AIプロバイダーの定義
export const AI_PROVIDERS: AIProvider[] = [
  openaiProvider,
  claudeProvider,
  geminiProvider,
  grokProvider,
  localProvider,
  claudeCliProvider,
  chatgptPlanProvider,
  geminiCliProvider,
];

/**
 * モデル定義が見つからないときの保守的な出力上限。
 *
 * 保存済み設定のモデルIDが更新でリストから消えた場合などに使う。
 * 8,192 は従来 AIContext のフォールバックと Local LLM の送信時クランプに
 * 使われていた値で、既存の挙動を変えないためにそのまま踏襲している。
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

/**
 * そのプロバイダーで API キーが必要か。未登録の ID は安全側（必要）に倒す。
 *
 * 以前は「provider !== 'local'」をキー要否の判定に使っていたが、
 * キー不要の CLI プロバイダーが加わったため、定義の requiresApiKey を見る。
 */
export const providerRequiresApiKey = (providerId?: string): boolean =>
  AI_PROVIDERS.find((p) => p.id === providerId)?.requiresApiKey ?? true;

/** サブスクリプションの利用枠で生成するプロバイダーか（CLI・Sign in with ChatGPT） */
export const isSubscriptionProvider = (providerId?: string): boolean =>
  AI_PROVIDERS.find((p) => p.id === providerId)?.subscription !== undefined;

/**
 * 画像の入力を受け付けるプロバイダーか。サブスク枠（CLI・ChatGPT プラン）は受け付けない。
 * 音声の扱いは storyMediaService の resolveAudioRoute が決める。
 * ローカルLLMは画像対応モデル（LLaVA 等）なら受け付けるため true とし、使う側で個別に判断する。
 */
export const providerAcceptsMediaInput = (providerId?: string): boolean =>
  !isSubscriptionProvider(providerId);

/** プロバイダーIDとモデルIDからモデル定義を引く。未登録なら undefined。 */
export const findModel = (providerId?: string, modelId?: string): AIModel | undefined =>
  AI_PROVIDERS.find((p) => p.id === providerId)?.models.find((m) => m.id === modelId)
  ?? (providerId === 'openai' ? AI_PROVIDERS.find(p => p.id === providerId)?.models.find(m =>
    modelId?.startsWith(`${m.id}-`) && /^\d{4}-\d{2}-\d{2}$/.test(modelId.slice(m.id.length + 1))) : undefined);

/** Explicit selection default; changing the display order must not change it. */
export const getDefaultModelId = (providerId: string): string => {
  const provider = AI_PROVIDERS.find(p => p.id === providerId);
  return provider?.defaultModelId ?? provider?.models[0]?.id ?? '';
};

/**
 * そのモデルが1リクエストで生成できる出力トークンの上限。
 *
 * 設定画面の入力上限・保存値のクランプ・API送信の3か所すべてがこの関数を通ることで、
 * 「画面は通すのにAPIが400を返す」ずれが起きないようにする。
 */
export const getMaxOutputTokens = (providerId?: string, modelId?: string): number =>
  findModel(providerId, modelId)?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;

/**
 * API に送る出力上限を決める。設定値をモデルの上限で頭打ちにする。
 *
 * 上限へのクランプは実際の出力量を減らさない（超過分は元々APIエラーか上限止まり）。
 * 入力欄の max 属性は手入力を止めないので、API境界のここで必ず1回通す。
 */
export const resolveMaxOutputTokens = (
  settings: Pick<AISettings, 'provider' | 'model' | 'maxTokens'>
): number => {
  const cap = getMaxOutputTokens(settings.provider, settings.model);
  const requested = settings.maxTokens;
  // 数値入力が空のとき parseInt は NaN を返す。NaN をそのまま送ると原因の分かりにくい400になる
  if (!Number.isFinite(requested) || requested <= 0) {
    return Math.min(DEFAULT_MAX_OUTPUT_TOKENS, cap);
  }
  return Math.max(1, Math.min(Math.floor(requested), cap));
};

// Android環境チェック: ローカルLLMはAndroidでは使用不可
const isAndroidPlatform = typeof window !== 'undefined' &&
  (window as Window & { __TAURI_PLATFORM__?: string }).__TAURI_PLATFORM__ === 'android';

// デスクトップ限定のプロバイダーは Tauri のデスクトップ版でしか動かない
// （ブラウザ版には子プロセスや待ち受けがなく、モバイル版は当面対象外）
const isDesktopApp = typeof window !== 'undefined' && isTauriEnvironment() &&
  !(typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

// Android環境ではローカルLLMプロバイダーを除外したリスト
export const AVAILABLE_PROVIDERS: AIProvider[] = AI_PROVIDERS.filter(p =>
  !(isAndroidPlatform && p.isLocal) && !(p.desktopOnly && !isDesktopApp));



















