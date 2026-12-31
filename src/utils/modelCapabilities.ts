import { isSubscriptionProvider } from '../services/providers';

/**
 * モデルごとのAPIパラメータ対応状況の判定。
 *
 * 接続テスト（AISettings）と実際の生成（aiService）で判定がずれると、
 * 「テストは通るのに生成で400」あるいはその逆が起きるため、ここに集約する。
 */

/**
 * OpenAI のリーズニング系モデル（GPT-5系 / GPT-6系 / o1・o3・o4系）か判定する。
 *
 * これらのモデルは max_tokens ではなく max_completion_tokens を使う。
 * また temperature の変更を受け付けない（OpenAI公式ドキュメント:
 * "temperature changes are not supported for reasoning models"）。
 */
export const isOpenAIReasoningModel = (model: string): boolean => {
  if (!model) return false;
  return /^gpt-[56](?:[.-]|$)/.test(model) || /^o[134](?:-|$)/.test(model);
};

/**
 * 音声ファイルを直接聴けるモデルか（公式ドキュメントで 2026-12-31 に確認）。
 *
 * - Gemini: 全モデル
 * - OpenAI: GPT-6.3 Astra だけ（Responses API の Audio understanding）
 * - Claude / Grok / サブスク枠 / ローカルLLM（Ollama・LM Studio）: 会話のAPIに音声を渡せない
 *
 * 新しいモデルが音声に対応したらここへ足す。足し忘れても文字起こし経由で動く。
 */
export const modelAcceptsAudio = (model: string, provider: string): boolean =>
  provider === 'gemini' || (provider === 'openai' && /^gpt-6\.3-astra(?:-|$)/.test(model));

/**
 * モデルが temperature パラメータを受け付けるか判定する。
 * 非対応モデルに temperature を送ると 400 になるため、リクエストボディから省略する。
 *
 * - Claude: opus 4.7 / 4.8 / 4.9 系、opus-5（opus-5-5 を含む）/ sonnet-5（5-5 を含む）/ haiku-5（5-5）/ fable-5 / mythos-5 系
 * - OpenAI: GPT-5 系・GPT-6 系および o1 / o3 / o4 系（リーズニングモデル）
 */
export const modelSupportsTemperature = (model: string, provider?: string): boolean => {
  // サブスク枠のプロバイダーは temperature を渡せない。Claude CLI には指定手段が無く、
  // ChatGPT プランは公式に非対応（Sign in with ChatGPT の Preview limitations）
  if (isSubscriptionProvider(provider)) return false;
  if (!model) return true;
  if ((!provider || provider === 'claude') && /^claude-(?:opus-4-[789](?:-|$)|(?:opus|sonnet|haiku|fable|mythos)-5(?:-|$))/.test(model)) return false;
  if ((!provider || provider === 'openai') && isOpenAIReasoningModel(model)) return false;
  return true;
};
