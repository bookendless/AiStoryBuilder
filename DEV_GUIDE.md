# 開発環境ガイド

このドキュメントは、AI Story Builder の開発およびビルドに関する技術的なガイドです。

## 🛠 技術スタック

本プロジェクトは以下の技術で構築されています：

- **Frontend Core**: [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/)
- **Build Tool**: [Vite](https://vitejs.dev/)
- **Styling**: [TailwindCSS](https://tailwindcss.com/)
- **Desktop Framework**: [Tauri v2](https://tauri.app/) (Rust backend)
- **Database**: [Dexie.js](https://dexie.org/) (IndexedDB wrapper)
- **AI Integration**: OpenAI SDK, Google Generative AI SDK, Anthropic SDK (Axios), xAI Grok (OpenAI compatible)

## 🚀 開発環境のセットアップ

### 前提条件

- **Node.js**: v20以上推奨
- **Rust**: Tauri（デスクトップアプリ）のビルドに必要
  - Windows: `winget install Rustlang.Rustup` または公式サイトからインストーラーを使用
  - Linux: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`

### 1. リポジトリのクローンと依存関係のインストール

```bash
git clone https://github.com/bookendless/AiStoryBuilder.git
cd AiStoryBuilder
npm install
```

### 2. 開発サーバーの起動

#### ブラウザモード（UI開発推奨）
Rustのビルドを待たずに素早くUI開発を行えます。

```bash
npm run dev
```
- アクセス: `http://localhost:5173`
- ブラウザモードでもプロキシ設定により、ローカルLLMへの接続が可能です。

#### デスクトップアプリモード (Tauri)
実際のデスクトップアプリとして動作確認する場合に使用します。

```bash
npm run tauri:dev
```

#### Androidアプリモード (Tauri)
Android実機またはエミュレーターでの動作確認に使用します。
（Android StudioおよびSDKの設定が必要です）

```bash
npm run tauri:dev:android
```

> ⚠️ Tauri CLI のモバイル系コマンドは `android` が先です。`npm run tauri build android` のような語順では
> デスクトップビルド扱いになり `error: unexpected argument 'android' found` で失敗します。
> 詳細は [docs/TAURI_ANDROID_BUILD_STATUS.md](docs/TAURI_ANDROID_BUILD_STATUS.md) を参照してください。

## 🔑 環境変数の設定

プロジェクトルートに `.env.local` ファイルを作成することで、APIキー等を自動読み込みできます。

```bash
# OpenAI
VITE_OPENAI_API_KEY=sk-xxx

# xAI Grok（OpenAI互換APIだが、キーは個別に設定）
VITE_GROK_API_KEY=xai-xxx

# Anthropic Claude
VITE_CLAUDE_API_KEY=sk-ant-xxx

# Google Gemini
VITE_GEMINI_API_KEY=xxx

# Local LLM Endpoint (Default)
VITE_LOCAL_LLM_ENDPOINT=http://localhost:11434/v1
```

> ⚠️ `VITE_*` 変数はビルド時にJSバンドルへ平文で埋め込まれます。配布ビルドには設定せず、APIキーはアプリ内の「AI設定」画面から登録してください（暗号化して保存されます）。`.env.local` は開発・テスト用途に限定してください。

## 🏗 ビルドとデプロイ

### Webアプリケーションとしてビルド

```bash
npm run build
# プレビュー
npm run preview
```

### デスクトップアプリ (Windows/Linux) としてビルド

```bash
npm run tauri:build
```
ビルド成果物は `src-tauri/target/release/bundle/` 配下に生成されます（Windowsなら `.exe` や `.msi`）。

### Androidアプリとしてビルド

```bash
# リリースビルド（tauri android build はデフォルトがリリースモード）
npm run tauri:build:android

# デバッグビルド
npm run tauri:build:android -- --debug
```

- リリースAPK: `src-tauri/gen/android/app/build/outputs/apk/universal/release/`
- デバッグAPK: `src-tauri/gen/android/app/build/outputs/apk/universal/debug/`

※ 初回は `npm run tauri:android:init` で Android プロジェクトを生成してください。
※ 手元のビルドは未署名APKになります。タグから作る公開版は、GitHub の Secrets（`ANDROID_KEYSTORE_BASE64` と `ANDROID_STORE_PASSWORD`）の鍵で `scripts/sign-android-apk.sh` が署名します。
※ Windowsでシンボリックリンクが使えない環境では `npm run tauri:build:android:windows` を使用してください。

前提環境・トラブルシューティングを含む詳細は [docs/TAURI_ANDROID_BUILD_STATUS.md](docs/TAURI_ANDROID_BUILD_STATUS.md) を参照。

## 🐛 デバッグとトラブルシューティング

### ローカルLLM (Ollama/LM Studio) への接続

開発モード（`npm run dev`）では、CORS制限を回避するためにViteのプロキシ設定が利用されます。
アプリ内のAI設定でエンドポイントを以下のように指定してください（通常はデフォルトで認識されます）：

- **Ollama**: `http://localhost:11434`
- **LM Studio**: `http://localhost:1234`

エンドポイントは `securityUtils.ts` の `isAllowedLocalEndpoint()` で検証され、ループバックと
私的アドレス（10.0.0.0/8、172.16.0.0/12、192.168.0.0/16）以外は拒否されます。
ホスト名は `localhost` のみ許可で、それ以外は名前解決で外部へ出うるため IPアドレス指定が必要です。
LAN上の別マシンでLLMを動かす場合は、そのマシンの私的IPを直接指定してください。

### Tauriビルドエラー

Rust周りのエラーが発生した場合：
1. `rustup update` でRustを最新版に更新してください。
2. `src-tauri/target` ディレクトリを削除してクリーンビルドを試してください。

## 📁 ディレクトリ構造

- `src/`: フロントエンドのソースコード
  - `components/`: Reactコンポーネント
  - `services/`: AI呼び出し、DB操作などのロジック層
  - `types/`: TypeScript型定義
  - `hooks/`: カスタムHooks
- `src-tauri/`: Tauriバックエンド（Rust）の設定とコード
- `scripts/`: ビルド補助スクリプト

---
より詳細な仕様については、ソースコードおよび `package.json` を参照してください。
