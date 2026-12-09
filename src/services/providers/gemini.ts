import { AIModel, AIProvider } from '../../types/ai';

// Geminiモデル定義
// descriptionは利用者に見える文言なので、裏の取れない数値・時期は書かないこと。
// 3.8 / 3.7 は公式モデル一覧で位置づけのみ確認済み。それ以外の世代の記述は未検証
// 2026年12月9日時点。Gemini 4 世代（Carbon / Neon / Hydrogen）は Firebase AI Logic の公式モデル一覧と
// Gemini API の料金ページで確認済み。Gemini 4 Argon は非推奨（2026年12月15日から Carbon へ転送）のため載せない。
// 3.7 Flash・3.5 Flash は非推奨で、Gemini Developer API ではそれぞれ 3.8 Flash・3.6 Flash へ転送される。
// 2.5 Pro / Flash は2026年12月1日から別モデルへ転送される（保存済み設定のために一覧には残す）。
// 既定は無料枠のある 3.8 Flash のまま（Gemini 4 は Hydrogen 以外が課金必須）。
// Gemini 4 の出力上限は「最大1Mトークンの長文生成」とあるが、通常の生成の上限は未確認のため 65,536 に揃えた
//
// 配列に AIModel[] を付けているのは、旧フィールド名 maxTokens が残っていたら
// コンパイルエラーにするため。型注釈なしで models: GEMINI_MODELS と代入すると
// 余剰プロパティ検査が効かず、古いキーが黙って生き残る。
const GEMINI_MODELS: AIModel[] = [
  // --- Gemini 3.8 Series (Stable, 既定) ---
  // 先頭はプロバイダー切替時の既定モデルになる。無料枠のある 3.8 Flash を置く
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: '最新のFlashモデル。長時間のエージェント実行や複雑なワークフロー向け。',
    // 1Mは3.x Flash系に揃えた値。3.8個別の上限は公式ドキュメントで確認できていない
    contextWindow: 1048576,
    // 未確認。3.6 / 3.5 の公式記載（最大65k出力）に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '長編の章立て・整合性チェックなど、長い文脈を扱う重い処理',
    latencyClass: 'fast',
  },

  // --- Gemini 4 Series (Stable, 2026年10〜11月) ---
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    description: '2026年11月10日リリースのGemini 4最上位。最も複雑な作業向け。1Mトークンコンテキスト（$4/$20）。課金設定が必要。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '最難関の長編構成・整合性検証、品質最優先の推敲',
    latencyClass: 'standard',
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    description: '2026年11月18日リリース。コード・分析向けの上位モデル。1Mトークンコンテキスト（$3/$15）。課金設定が必要。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '複雑な構成・設定の整合性分析、長い文脈での推論',
    latencyClass: 'standard',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    description: '2026年11月12日リリース。日常用途向けのGemini 4（Flashの後継）。1Mトークンコンテキスト（$1.50/$7.50）。無料枠あり。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '日常的な執筆の主力、章ごとの草案生成',
    latencyClass: 'fast',
  },

  // --- Gemini 3.7 Series (Previous-gen) ---
  {
    id: 'gemini-3.7-flash',
    name: 'Gemini 3.7 Flash',
    description: '【非推奨】リクエストは gemini-3.8-flash に転送されます。3.8 Flash への切り替えを推奨。',
    contextWindow: 1048576,
    // 未確認。3.6 / 3.5 の公式記載に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '複雑なコーディングサイクルを伴う高速エージェントループ、エージェント実行タスク',
    latencyClass: 'fast',
  },

  // --- Gemini 3.6 Series (Previous-gen, GA) ---
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    description: '2026年7月GA。前世代Flash。速度とマルチモーダル性能のバランスに優れる（最新はgemini-3.8-flash）。1Mトークン入力/最大65k出力。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '汎用エージェントタスク、日常的なマルチモーダル処理',
    latencyClass: 'fast',
  },

  // --- Gemini 3.5 Series (GA) ---
  {
    id: 'gemini-3.5-flash',
    name: 'Gemini 3.5 Flash',
    description: '【非推奨】リクエストは gemini-3.6-flash に転送されます。3.8 Flash への切り替えを推奨。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '高速マルチモーダル処理、エージェントワークフロー、コスト効率の高いタスク',
    latencyClass: 'fast',
  },

  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    description: '2026年7月GA。3.5世代最速・最安価な高スループット向けモデル。サブエージェントタスクやドキュメント解析に最適。1Mトークン入力/最大65k出力。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '大量エージェントワークフロー、単純なデータ抽出、レイテンシ・コスト最優先タスク',
    latencyClass: 'fast',
  },

  // --- Gemini 3.1 Series (Latest Preview) ---
  {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro (Preview)',
    description: '2026年2月登場のプレビュー版Pro。高度な推論・コーディング・長大マルチモーダル処理に対応（3.5 Proは未提供）',
    contextWindow: 1048576,
    // 未確認。2.5 Pro の公式値（65,536）に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: 'エージェントワークフロー、複雑なプログラミングタスク、高度なデータ分析',
    latencyClass: 'standard',
  },
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash (Preview)',
    description: '2026年2月登場。フロンティアクラスの性能を低コストで提供するプレビュー版',
    contextWindow: 2000000,
    // 未確認。Gemini系の公式記載に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', 'コード実行'],
    recommendedUse: '高速なマルチモーダル処理、リアルタイム応答、大量のデータ分析',
    latencyClass: 'fast',
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash-Lite',
    description: '2026年2月登場。最も費用対効果の高いマルチモーダルモデル。最低レイテンシ。',
    contextWindow: 2000000,
    // 未確認。Gemini系の公式記載に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', 'コード実行'],
    recommendedUse: '大量処理、リアルタイム応答、コスト最優先タスク',
    latencyClass: 'fast',
  },

  // --- Gemini 2.5 Series (Stable GA) ---
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    description: '【転送中】2026年12月1日から別モデルに転送されます。gemini-4-neon などへの切り替えを推奨。',
    contextWindow: 2000000,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', 'オーディオ', '思考モード', 'コード実行'],
    recommendedUse: '長期プロジェクトの統合管理や分析、複雑なエージェントタスク',
    latencyClass: 'standard',
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    description: '【転送中】2026年12月1日から gemini-3.5-flash-lite に転送されます。gemini-3.8-flash への切り替えを推奨。',
    contextWindow: 1000000,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '思考モード'],
    recommendedUse: '画像分析付きキャラクター補完や大量生成',
    latencyClass: 'fast',
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash Lite',
    description: '【利用制限あり】過去に利用実績のあるユーザーのみ利用可能（新規はgemini-3.5-flash-liteを推奨）。2.5世代の最速・最安価モデル。',
    contextWindow: 1000000,
    maxOutputTokens: 65536,
    capabilities: ['テキスト'],
    recommendedUse: '反復的な短文生成・要約',
    latencyClass: 'fast',
  },
];

// Geminiプロバイダー定義
export const geminiProvider: AIProvider = {
  id: 'gemini',
  defaultModelId: 'gemini-3.8-flash',
  name: 'Google Gemini',
  requiresApiKey: true,
  description: 'Google AI Studio / Generative Language API。長大なコンテキストとマルチモーダルに対応。',
  apiDocsUrl: 'https://ai.google.dev/api',
  recommendedUses: [
    '長編小説の執筆・推敲（創作用途の推奨プロバイダー）',
    '大規模な設定資料や資料集の処理',
    '画像・音声を併用したリサーチ',
    '長大な草案や要約の一括生成',
  ],
  regions: ['Global', 'Japan'],
  models: GEMINI_MODELS,
};

