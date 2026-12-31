import { AIModel, AIProvider } from '../../types/ai';

// Claudeモデル定義（2026年12月31日時点の公式モデル一覧を反映）
//
// descriptionは利用者に見える文言なので、公式ドキュメントで裏の取れない数値・時期は書かないこと。
//
// AIModel[] の注釈は、旧フィールド名 maxTokens の残存をコンパイルエラーにするため。
// 出力上限を超える max_tokens は Claude API では 400（invalid_request_error）になる。
//
// Opus 5.6 / Sonnet 5.6 / Fable 5.2 / 5.1 / Opus 5.5 / Sonnet 5.5 / Haiku 5.5 は思考が既定で有効で、非ストリーミング応答の先頭に thinking ブロックが来る。
// 応答の解析は text ブロックだけを拾うこと（aiService の Claude 分岐を参照）。
const CLAUDE_MODELS: AIModel[] = [
  // --- 現行世代（Opus 5.6 / Sonnet 5.6 / Fable 5.2 / Haiku 5.5） ---
  // 先頭はプロバイダー切替時の既定モデルになる（AISettings が models[0] を選ぶ）。
  // 主力の Opus 5.6 を置き、高価な Fable 5.2 は後ろにする
  {
    id: 'claude-opus-5-6',
    name: 'Claude Opus 5.6',
    description: '2026年12月21日リリースの最新Opus。多くの用途で最初に選べる主力モデル。思考は常時有効。1Mコンテキスト、最大128k出力（$4/$20）。データの30日間保持が前提で、ゼロデータ保持契約の組織では使えない場合があります',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '日常の執筆から複雑な構成・分析まで幅広く使える主力モデル',
    latencyClass: 'standard',
  },
  {
    id: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    description: '2026年12月21日リリースの最新Sonnet。速度と知能のバランスに優れる。思考は常時有効。1Mコンテキスト、最大128k出力（$2/$10）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '長文推論', 'エージェント'],
    recommendedUse: '日常的な執筆の主力、計画立案、長文脈での推論',
    latencyClass: 'standard',
  },
  {
    id: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    description: '最新の最上位モデル（Fable 5.1 の後継で値下げ）。難度の高い推論と長時間のエージェント作業向け。思考は常時有効。1Mコンテキスト、最大128k出力（$8/$40）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
  },
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    description: '最新のHaiku。高速・低価格。1Mコンテキスト、最大128k出力（10万トークンまでの入力は$0.10/$0.50、超えると$0.50/$2.50）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン'],
    recommendedUse: '高速チャット、大量のアイデア出し、要約',
    latencyClass: 'fast',
  },

  // --- 旧世代（いずれも引き続き利用可能） ---
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    description: '2026年9月22日リリース。前世代のOpus（最新は claude-opus-5-6・同価格）。思考は常時有効。1Mコンテキスト、最大128k出力（$4/$20）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '日常の執筆から複雑な構成・分析まで幅広く使える主力モデル',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    description: '前世代のSonnet（最新は claude-sonnet-5-6・同価格）。1Mコンテキスト、最大128k出力（$2/$10）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '長文推論', 'エージェント'],
    recommendedUse: '日常的な執筆の主力、計画立案、長文脈での推論',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-fable-5-1',
    name: 'Claude Fable 5.1',
    description: '2026年9月1日リリース。前世代の最上位モデル（claude-fable-5-2 への移行を推奨。5.2 の方が安価）。思考は常時有効。1Mコンテキスト、最大128k出力（$10/$50）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-sonnet-5',
    name: 'Claude Sonnet 5',
    description: '前世代のSonnet（claude-sonnet-5-6 への移行を推奨）。1Mコンテキスト、最大128k出力（$2/$10）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '長文推論', 'エージェント'],
    recommendedUse: '日常的な執筆の主力、計画立案、長文脈での推論',
    latencyClass: 'standard',
    legacy: true,
  },

  {
    id: 'claude-haiku-4-5-20251001',
    name: 'Claude Haiku 4.5',
    description: '2025年10月登場。前世代のHaiku（claude-haiku-5-5 への移行を推奨）。200kコンテキスト（$1/$5）',
    contextWindow: 200000,
    maxOutputTokens: 64000,
    capabilities: ['テキスト', 'ビジョン'],
    recommendedUse: '高速チャット、大量のアイデア出し',
    latencyClass: 'fast',
    legacy: true,
  },

  // --- レガシー（公式ドキュメント上は legacy 扱い。いずれも引き続き利用可能） ---
  {
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    description: '2026年6月9日GA。レガシー版Opus（claude-opus-5-6への移行を推奨）。複雑なエージェントコーディング・エンタープライズ用途向け。1Mコンテキスト、最大128k出力（$5/$25）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '複雑な分析、長期エージェントタスク、高度な専門領域',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-fable-5',
    name: 'Claude Fable 5',
    description: '2026年6月9日GA。レガシー版の最上位モデル（claude-fable-5-2への移行を推奨）。思考は常時有効。1Mコンテキスト、最大128k出力（$10/$50）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-opus-4-8',
    name: 'Claude Opus 4.8',
    description: 'レガシー版Opus（claude-opus-5-6への移行を推奨）。複雑な推論・長期エージェントコーディング向け。1Mコンテキスト、最大128k出力',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '最高難易度の分析、長期エージェントタスク、高度な専門領域',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-opus-4-7',
    name: 'Claude Opus 4.7',
    description: '2026年登場。レガシー版フラッグシップ（claude-opus-5-6への移行を推奨）。1Mコンテキスト、最大128k出力',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '高難易度の分析、長期エージェントタスク、高度な専門領域',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    description: '2026年2月登場。レガシー版Sonnet（claude-sonnet-5-6への移行を推奨）。1Mコンテキスト',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '長文推論', 'エージェント'],
    recommendedUse: '計画立案、知識作業、デザイン、長文脈での推論',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-opus-4-6',
    name: 'Claude Opus 4.6',
    description: '2026年2月登場。レガシー版フラッグシップ（claude-opus-5-6への移行を推奨）',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '複雑な分析、長期的なエージェントタスク、高度な専門領域',
    latencyClass: 'standard',
    legacy: true,
  },
  {
    id: 'claude-opus-4-5-20251101',
    name: 'Claude Opus 4.5',
    description: '【終了予定】2027年1月22日に提供終了。claude-opus-5-6 への移行を推奨。200kコンテキスト（$5/$25）',
    contextWindow: 200000,
    maxOutputTokens: 64000,
    capabilities: ['テキスト', 'ビジョン', '高度推論', 'エージェント'],
    recommendedUse: '最高難易度の執筆、複雑な構成の完全な制御',
    latencyClass: 'standard',
    legacy: true,
  },
];

// Claudeプロバイダー定義
export const claudeProvider: AIProvider = {
  id: 'claude',
  defaultModelId: 'claude-opus-5-6',
  name: 'Anthropic Claude',
  requiresApiKey: true,
  description: 'Claude 5系（Opus 5.6 / Sonnet 5.6 / Fable 5.2 / Haiku 5.5）と、旧世代の各モデル。長文要約や整合性チェックに強みがあります。',
  apiDocsUrl: 'https://platform.claude.com/docs/en/api/messages',
  recommendedUses: [
    '長文の推敲や構造化された要約',
    '厳密なトーンコントロールが必要なキャラクター表現',
    '設定資料の整合性チェック',
  ],
  regions: ['US', 'EU', 'JP (Preview)'],
  models: CLAUDE_MODELS,
};

