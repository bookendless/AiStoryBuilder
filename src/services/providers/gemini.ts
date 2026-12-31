import { AIModel, AIProvider } from '../../types/ai';

// Geminiモデル定義
// descriptionは利用者に見える文言なので、裏の取れない数値・時期は書かないこと。
// 2026年12月31日時点。公式の料金ページ・廃止予定ページと Firebase AI Logic のモデル一覧で確認済み。
// 別モデルへ転送されるもの（4 Argon・3.7 Flash・3.5 Flash・2.5 Pro・2.5 Flash）は載せない。
// 保存済みの選択は retiredModels.ts で転送先へ読み替える。
// 既定は無料枠のある 3.8 Flash（Helium にも無料枠がある。Carbon / Neon は課金必須）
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
    description: '無料枠のある既定モデル。長時間のエージェント実行や複雑なワークフロー向け。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '長編の章立て・整合性チェックなど、長い文脈を扱う重い処理',
    latencyClass: 'fast',
  },

  // --- Gemini 4 世代 (Stable, 2026年11〜12月) ---
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    description: '2026年12月18日リリースの最新モデル（4 Hydrogen の後継）。大量処理・資料分析向けの高速モデル。1Mトークンコンテキスト（$1.50/$7.50）。無料枠あり。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '日常的な執筆の主力、章ごとの草案生成、資料の読み込み',
    latencyClass: 'fast',
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    description: '2026年11月10日リリースのGemini 4最上位。最も複雑な作業向け。1Mトークンコンテキスト（$4/$20）。課金設定が必要。',
    contextWindow: 1048576,
    // 公式の上限は通常の応答で32,768、ストリーミングで65,536。両方で通る値にする
    maxOutputTokens: 32768,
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
    description: '2026年11月12日リリース。日常用途向けのGemini 4（後継は gemini-helium・同価格）。1Mトークンコンテキスト（$1.50/$7.50）。無料枠あり。',
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', '思考モード', 'コード実行'],
    recommendedUse: '日常的な執筆の主力、章ごとの草案生成',
    latencyClass: 'fast',
    legacy: true,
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
    legacy: true,
  },

  // --- Gemini 3.5 Series (GA) ---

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
    legacy: true,
  },
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash (Preview)',
    description: '2026年2月登場。フロンティアクラスの性能を低コストで提供するプレビュー版',
    contextWindow: 1048576,
    // 未確認。Gemini系の公式記載に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', 'コード実行'],
    recommendedUse: '高速なマルチモーダル処理、リアルタイム応答、大量のデータ分析',
    latencyClass: 'fast',
    legacy: true,
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash-Lite',
    description: '2026年5月登場の低コストモデル。早ければ2027年5月7日に提供終了（後継は gemini-3.5-flash-lite）。',
    contextWindow: 1048576,
    // 未確認。Gemini系の公式記載に揃えた
    maxOutputTokens: 65536,
    capabilities: ['テキスト', 'ビジョン', '動画', '音声', 'PDF', 'コード実行'],
    recommendedUse: '大量処理、リアルタイム応答、コスト最優先タスク',
    latencyClass: 'fast',
    legacy: true,
  },

  // --- Gemini 2.5 Series (Stable GA) ---
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash Lite',
    description: '【利用制限あり】過去に利用実績のあるユーザーのみ利用可能（新規はgemini-3.5-flash-liteを推奨）。2.5世代の最安価モデル。',
    contextWindow: 1000000,
    maxOutputTokens: 65536,
    capabilities: ['テキスト'],
    recommendedUse: '反復的な短文生成・要約',
    latencyClass: 'fast',
    legacy: true,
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

