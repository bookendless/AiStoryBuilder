import { AIModel, AIProvider } from '../../types/ai';
import { claudeProvider } from './claude';

// Claude Code CLI（サブスクリプション枠）経由で使うモデル。
//
// 上限値は API 版の定義をそのまま流用する（同じモデルを CLI が呼ぶだけなので）。
// 説明文だけ差し替えるのは、API 版の説明に従量課金の単価が書いてあり、
// サブスク枠で動くこのプロバイダーでは誤解を招くため。
const CLI_MODEL_IDS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001', 'claude-fable-5-1'];

const CLAUDE_CLI_MODELS: AIModel[] = CLI_MODEL_IDS.flatMap((id) => {
  const base = claudeProvider.models.find((m) => m.id === id);
  return base
    ? [{ ...base, description: `${base.name} を Claude Code のサブスクリプション枠で実行します。利用量は Pro/Max プランの上限に計上されます` }]
    : [];
});

// Claude Code CLI プロバイダー定義（デスクトップ版専用・実験中）
export const claudeCliProvider: AIProvider = {
  id: 'claude-cli',
  defaultModelId: 'claude-sonnet-5',
  name: 'Claude（サブスクリプション）',
  requiresApiKey: false,
  subscription: 'cli',
  desktopOnly: true,
  description: 'インストール済みの Claude Code をヘッドレスで呼び出し、Pro/Max プランの利用枠で生成します。事前にターミナルで claude を起動してログインしておく必要があります。デスクトップ版のみ。',
  recommendedUses: [
    'API キーを用意せずにサブスクリプションで執筆したい場合',
  ],
  models: CLAUDE_CLI_MODELS,
};
