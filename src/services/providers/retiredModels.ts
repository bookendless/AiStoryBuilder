/**
 * 提供が終了した（または提供元が別モデルへ転送している）モデルと、引き継ぎ先。
 *
 * 保存済みの設定がこれらのままだと、終了済みのモデルでは生成がすべて失敗する。
 * 起動時に設定を読み込むところで引き継ぎ先へ読み替える。引き継ぎ先は各社の公式の推奨に従い、
 * 転送中のモデルは実際に応答している転送先と同じにする（使えるモデルは勝手に置き換えない）。
 *
 * from は終了日（転送開始日が公表されていないものは確認した日）。それより前は読み替えないので、終了予定のモデルも先に登録しておける。
 */
const RETIRED_MODELS: Record<string, Record<string, { to: string; from: string }>> = {
  // https://platform.claude.com/docs/en/about-claude/model-deprecations
  claude: {
    'claude-sonnet-4-5-20250929': { to: 'claude-sonnet-5-6', from: '2026-11-30' },
    'claude-opus-4-5-20251101': { to: 'claude-opus-5-6', from: '2027-01-22' },
  },
  // https://developers.openai.com/api/docs/deprecations
  openai: {
    'o3-mini': { to: 'gpt-5.6-sol', from: '2026-10-23' },
    'o4-mini': { to: 'gpt-5.6-terra', from: '2026-10-23' },
    'o3': { to: 'gpt-6.2-sol', from: '2026-12-11' },
    'gpt-4o': { to: 'gpt-6-luna', from: '2027-01-14' },
    'gpt-4o-mini': { to: 'gpt-6-luna', from: '2027-01-14' },
    'gpt-5.4-nano': { to: 'gpt-6-luna', from: '2027-04-01' },
  },
  // https://ai.google.dev/gemini-api/docs/deprecations
  gemini: {
    'gemini-3.7-flash': { to: 'gemini-3.8-flash', from: '2026-12-09' },
    'gemini-3.5-flash': { to: 'gemini-3.6-flash', from: '2026-12-09' },
    'gemini-2.5-pro': { to: 'gemini-3.8-flash', from: '2026-12-01' },
    'gemini-2.5-flash': { to: 'gemini-3.5-flash-lite', from: '2026-12-01' },
  },
};

/** 提供終了済みのモデルなら引き継ぎ先のIDを、それ以外は渡されたIDをそのまま返す */
export const resolveRetiredModel = (providerId: string, modelId: string, now = Date.now()): string => {
  const entry = RETIRED_MODELS[providerId]?.[modelId];
  return entry && now >= Date.parse(entry.from) ? entry.to : modelId;
};
