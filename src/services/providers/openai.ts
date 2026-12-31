import { AIModel, AIProvider } from '../../types/ai';

// OpenAIモデル定義（2026年12月9日時点の公式モデル一覧を反映）
//
// descriptionは利用者に見える文言なので、公式ドキュメントで裏の取れない数値・時期は書かないこと。
// 公式のモデル個別ページにある日付は知識カットオフで、リリース日ではない。取り違えないこと。
// GPT-6 Astra は通常のAPIで提供されるが、組織の管理者が有効化するまで呼べない場合がある。
//
// AIModel[] の注釈は、旧フィールド名 maxTokens の残存をコンパイルエラーにするため。
// 出力上限を超える max_tokens / max_completion_tokens は OpenAI API では 400 になる。
const OPENAI_MODELS: AIModel[] = [
  // --- GPT-6.3 / 6.2 / 6.1 Series (Current Generation) ---
  // 先頭はプロバイダー切替時の既定モデルになる（AISettings が models[0] を選ぶ）。
  // Astra は高価なため先頭に置かず、GPT-6 Sol と同価格の GPT-6.2 Sol を既定にする。
  // GPT-6.2 系は reasoning effort に none を指定できない（このアプリは effort を送らないので影響なし）
  {
    id: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    description: '最新世代の主力モデル。複雑な作業を低コストで。1.05Mトークンコンテキスト、最大128k出力（$2/$10）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '日常的な執筆・分析の主力、複雑な構成・エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    description: '最新のOpenAI最上位モデル。音声を直接聴けるOpenAIで唯一のモデル。1.05Mトークンコンテキスト、最大128k出力（$8/$40）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', '音声', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '音声からの物語づくり、最難関の長編構成・整合性検証',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    description: '1つ前のOpenAI最上位モデル（最新は gpt-6.3-astra）。最も難しい作業向け。1.05Mトークンコンテキスト、最大128k出力（$8/$40）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    description: 'GPT-6.1 世代の中位モデル。性能と価格のバランス型。1.05Mトークンコンテキスト、最大128k出力（$1/$5）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', '高度推論'],
    recommendedUse: '日常的な執筆、章ごとの草案生成をコストを抑えて',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    description: 'GPT-6.1 世代の主力モデル（最新は gpt-6.2-sol）。1.05Mトークンコンテキスト、最大128k出力（$2/$10）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '日常的な執筆・分析、複雑な構成',
    latencyClass: 'standard',
  },

  // --- GPT-6 Series (2026年9月) ---
  {
    id: 'gpt-6-sol',
    name: 'GPT-6 Sol',
    description: '2026年9月22日リリース。GPT-6 世代の主力モデル（最新は gpt-6.2-sol）。1.05Mトークンコンテキスト、最大128k出力（$2/$10）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '日常的な執筆・分析の主力、複雑な構成・エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    description: '2026年9月登場。GPT-6 世代の最上位モデル（最新は gpt-6.2-astra。6.2 の方が安価）。1.05Mトークンコンテキスト、最大128k出力（$10/$50）。組織の管理者による有効化が必要な場合あり。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    description: '2026年9月22日リリース。大量処理向けの低コスト版。1.05Mトークンコンテキスト、最大128k出力（$0.10/$0.50）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', '高度推論'],
    recommendedUse: '高速な文章生成、大量のアイデア出し、コスト最優先のタスク',
    latencyClass: 'fast',
  },

  // --- GPT-5.6 Series (Previous Generation, 2026-07-09 GA) ---
  {
    id: 'gpt-5.6-sol',
    name: 'GPT-5.6 Sol',
    description: '2026年7月9日GA。前世代のフラッグシップ（最新はgpt-6系）。1.05Mトークンコンテキスト、最大128k出力。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '最も複雑な実装・分析・エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-5.6-terra',
    name: 'GPT-5.6 Terra',
    description: '2026年7月9日GA。前世代の中位モデル（最新はgpt-6系）。1.05Mトークンコンテキスト、最大128k出力。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '日常的な執筆・分析の主力、エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-5.6-luna',
    name: 'GPT-5.6 Luna',
    description: '2026年7月9日GA。前世代の低コスト版（最新はgpt-6-luna）。1.05Mトークンコンテキスト、最大128k出力。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', '高度推論'],
    recommendedUse: '高速な文章生成、コスト効率重視のタスク',
    latencyClass: 'fast',
  },

  // --- GPT-5.5 / 5.4 Series (Previous Generation) ---
  {
    id: 'gpt-5.5',
    name: 'GPT-5.5',
    description: '2026年4月下旬登場の旧フラッグシップ（gpt-6-solへの移行を推奨）。1.05Mトークンコンテキスト。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '複雑な実装、リファクタリング、分析、エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    description: '2026年3月登場。1.05Mトークンコンテキスト。複雑な分析・エージェントに最適（最新はgpt-6系）。',
    contextWindow: 1050000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '複雑な実装、リファクタリング、分析、エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-5.4-mini',
    name: 'GPT-5.4 mini',
    description: '2026年3月登場。GPT-5.4の高速・低コスト版。400kトークンコンテキスト。',
    contextWindow: 400000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード'],
    recommendedUse: '高速なコード生成、チャットボット、大量データ処理',
    latencyClass: 'fast',
  },
  {
    id: 'gpt-5.4-nano',
    name: 'GPT-5.4 nano',
    description: '2026年3月登場。最速・最安価なGPT-5.4ファミリー。400kトークンコンテキスト。',
    contextWindow: 400000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト'],
    recommendedUse: '単純なテキスト生成、高速な応答',
    latencyClass: 'fast',
  },

  // --- Reasoning Models ---
  {
    id: 'o4-mini',
    name: 'OpenAI o4-mini',
    description: '【移行推奨】2026年10月23日にスナップショット提供終了予定。gpt-5.6-terraへの移行を推奨。高スループット向け推論特化モデル。200kトークンコンテキスト。',
    contextWindow: 200000,
    maxOutputTokens: 100000,
    capabilities: ['テキスト', '高度推論', 'コード'],
    recommendedUse: '科学・数学・コーディングの高速推論、大量処理',
    latencyClass: 'fast',
  },
  {
    id: 'o3',
    name: 'OpenAI o3',
    description: '【移行推奨】2026年12月11日にスナップショット提供終了予定。gpt-5.6-solへの移行を推奨。推論特化フラッグシップモデル。200kトークンコンテキスト。最大100k出力。',
    contextWindow: 200000,
    maxOutputTokens: 100000,
    capabilities: ['テキスト', '高度推論', 'コード'],
    recommendedUse: '最高難易度の論理・数学・科学タスク',
    latencyClass: 'standard',
  },
  {
    id: 'o3-mini',
    name: 'OpenAI o3-mini',
    description: '【移行推奨】2026年10月23日にスナップショット提供終了予定。gpt-5.6-lunaへの移行を推奨。コーディングと論理推論に特化した軽量推論モデル。200kトークンコンテキスト。',
    contextWindow: 200000,
    maxOutputTokens: 100000,
    capabilities: ['テキスト', '推論', 'コード'],
    recommendedUse: '論理パズルの解決、コード検証',
    latencyClass: 'fast',
  },

  // --- Legacy Models ---
  {
    id: 'gpt-5.2',
    name: 'GPT-5.2',
    description: '【移行推奨】旧世代のフラッグシップ。gpt-6-solへの移行を推奨。400kトークンコンテキスト、最大128k出力。',
    contextWindow: 400000,
    maxOutputTokens: 128000,
    capabilities: ['テキスト', 'ビジョン', 'コード', 'エージェント', '高度推論'],
    recommendedUse: '複雑な実装、リファクタリング、分析、エージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    description: '【移行推奨】旧世代モデル。gpt-6-solへの移行を推奨。',
    contextWindow: 128000,
    maxOutputTokens: 16384,
    capabilities: ['テキスト', 'ビジョン', '高度推論'],
    recommendedUse: '重要なドキュメント作成、精密な指示の実行',
    latencyClass: 'standard',
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    description: '【移行推奨】旧世代モデル。gpt-6-lunaへの移行を推奨。',
    contextWindow: 128000,
    maxOutputTokens: 16384,
    capabilities: ['テキスト', 'ビジョン', '高度推論'],
    recommendedUse: '重要なドキュメント作成、精密な指示の実行',
    latencyClass: 'standard',
  },
];

// OpenAIプロバイダー定義
export const openaiProvider: AIProvider = {
  id: 'openai',
  defaultModelId: 'gpt-6.2-sol',
  name: 'OpenAI GPT',
  requiresApiKey: true,
  description: 'OpenAI Chat Completions API（このアプリでの送信経路）。gpt-6.3 Astra・gpt-6系（Astra/Sol/Luna）・gpt-5.6系（Sol/Terra/Luna）・gpt-5.4系・o3系・o4-miniを利用できます。',
  apiDocsUrl: 'https://platform.openai.com/docs/api-reference/responses',
  recommendedUses: [
    '高品質な文章生成と草案執筆',
    '画像を含むキャラクター分析などのマルチモーダル処理',
    '複雑なプロット検証や推論タスク',
  ],
  regions: ['Global', 'US', 'EU'],
  models: OPENAI_MODELS,
};

