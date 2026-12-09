import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, LogOut, RefreshCw } from 'lucide-react';
import { Modal } from './common/Modal';
import { ChatGptLogo } from './ChatGptLogo';
import {
  getChatGptPlanStatus,
  openChatGptManageUsage,
  refreshChatGptPlanModels,
  resetChatGptRegistration,
  signOutChatGpt,
  startChatGptSignIn,
  type ChatGptPlanStatus,
  type ChatGptSignOutResult,
} from '../services/chatgptPlanService';
import type { ChatGptPlanModelInfo } from '../services/providers/chatgptPlan';

interface ChatGptPlanPanelProps {
  /** モデル一覧を取得し直したとき。設定画面側で選択中のモデルを合わせるのに使う */
  onModelsChanged: (models: ChatGptPlanModelInfo[]) => void;
}

/**
 * Sign in with ChatGPT のログイン状態と利用枠の案内。
 *
 * 文言は OpenAI の UI 指針（https://developers.openai.com/siwc/ui-ux-guidelines）に合わせている。
 * 「Continue with ChatGPT」「Using ChatGPT plan」「Manage usage」と初回の説明は指針の指定なので、
 * 英語の表記を残したまま日本語の説明を添える。
 */
export const ChatGptPlanPanel: React.FC<ChatGptPlanPanelProps> = ({ onModelsChanged }) => {
  const [status, setStatus] = useState<ChatGptPlanStatus | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // ログアウトは失効の確認に時間がかかることがある。二重に押すと失効失敗のお知らせが上書きされるため止める
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const cancelSignInRef = useRef<(() => void) | null>(null);

  const loadModels = useCallback(async () => {
    setIsLoadingModels(true);
    try {
      onModelsChanged(await refreshChatGptPlanModels());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // ログイン切れでモデル取得に失敗した場合は、表示もログアウト状態に戻す
      setStatus(await getChatGptPlanStatus().catch(() => null));
    } finally {
      setIsLoadingModels(false);
    }
  }, [onModelsChanged]);

  useEffect(() => {
    let active = true;
    getChatGptPlanStatus()
      .then((s) => { if (active) setStatus(s); })
      .catch((e: unknown) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : String(e));
        // 状態が分からないままだとログインボタンが押せなくなるため、未ログインとして扱う
        setStatus({ signedIn: false });
      });
    return () => {
      active = false;
      // 設定画面を閉じたら、ブラウザでのログイン待ちも打ち切る
      cancelSignInRef.current?.();
    };
  }, []);

  const handleSignIn = async () => {
    setError('');
    setNotice('');
    setIsSigningIn(true);
    const { result, cancel } = startChatGptSignIn();
    cancelSignInRef.current = cancel;
    try {
      const signedIn = await result;
      setStatus({ signedIn: true, email: signedIn.email });
      if (signedIn.firstSignIn) setShowWelcome(true);
      await loadModels();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      cancelSignInRef.current = null;
      setIsSigningIn(false);
    }
  };

  /** 失効を確認できなかったときは、その旨を伝える（公式の指定） */
  const reportSignOut = (result: ChatGptSignOutResult, done: string) => {
    setNotice(result.revoked
      ? done
      : `${done}ただし通信の問題で、OpenAI 側でログイン情報を無効にできたか確認できませんでした。気になる場合は ChatGPT の設定からこのアプリの接続を解除してください。`);
  };

  const handleSignOut = async () => {
    setError('');
    setNotice('');
    setIsSigningOut(true);
    try {
      reportSignOut(await signOutChatGpt(), 'ログアウトしました。');
      setStatus({ signedIn: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSigningOut(false);
    }
  };

  // ブラウザでエラーが出てアプリに戻らない（端末の登録が取り消されている）ときの抜け道
  const handleResetRegistration = async () => {
    setError('');
    setNotice('');
    setIsSigningOut(true);
    try {
      reportSignOut(await resetChatGptRegistration(), '端末の登録をリセットしました。もう一度ログインしてください。');
      setStatus({ signedIn: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleManageUsage = () => {
    void openChatGptManageUsage().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <div className="mt-4 p-4 border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 space-y-3">
      {status?.signedIn ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
              {status.email ? `${status.email} でログイン中` : 'ログイン中'}
            </p>
            <button
              type="button"
              onClick={() => { void handleSignOut(); }}
              disabled={isSigningOut}
              className="inline-flex items-center px-3 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 font-['Noto_Sans_JP']"
            >
              <LogOut className="h-3.5 w-3.5 mr-1" />
              {isSigningOut ? 'ログアウト中…' : 'ログアウト'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20">
            {/* 利用枠の表示にも ChatGPT のロゴを添える（公式指針）。ロゴの色は承認済みの黒・白に限る */}
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
              <ChatGptLogo className="shrink-0 text-black dark:text-white" />
              Using ChatGPT plan
            </span>
            <button
              type="button"
              onClick={handleManageUsage}
              className="inline-flex items-center text-sm text-emerald-700 dark:text-emerald-300 hover:underline"
            >
              Manage usage
              <ExternalLink className="h-3.5 w-3.5 ml-1" />
            </button>
            <p className="w-full text-xs text-emerald-800 dark:text-emerald-200 font-['Noto_Sans_JP']">
              このアプリでの生成は ChatGPT プランの利用枠を使います。アプリごとの上限は ChatGPT の設定で変えられます。
            </p>
          </div>
          <button
            type="button"
            onClick={() => { void loadModels(); }}
            disabled={isLoadingModels}
            className="inline-flex items-center text-xs text-purple-600 dark:text-purple-300 hover:underline disabled:opacity-50 font-['Noto_Sans_JP']"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${isLoadingModels ? 'animate-spin' : ''}`} />
            {isLoadingModels ? 'モデル一覧を取得中…' : '使えるモデルの一覧を更新'}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
            ブラウザで ChatGPT にログインし、このアプリで Plus / Pro プランの利用枠を使うことを許可してください。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {/* 公式の承認済み形式に合わせる（高さ45px・左右20px・間隔12px・角丸12px・15px/500）。
                ライトテーマは continue-black（黒地に白）、ダークテーマは白地に黒の形式を使う。
                公式のフォント（Inter）は外部フォントを読まない方針のためシステムの sans-serif で代える */}
            <button
              type="button"
              onClick={() => { void handleSignIn(); }}
              disabled={isSigningIn || isSigningOut || status === null}
              className="inline-flex items-center justify-center gap-3 h-[45px] w-[242px] max-w-full px-5 rounded-xl bg-black text-white dark:bg-white dark:text-black text-[15px] font-medium leading-[18px] font-sans disabled:opacity-50"
            >
              <ChatGptLogo className="shrink-0" />
              <span>Continue with ChatGPT</span>
            </button>
            {isSigningIn && (
              <>
                <span className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">ブラウザでログインしてください…</span>
                <button
                  type="button"
                  onClick={() => cancelSignInRef.current?.()}
                  className="text-sm text-gray-600 dark:text-gray-400 hover:underline font-['Noto_Sans_JP']"
                >
                  中止
                </button>
              </>
            )}
          </div>
          {!isSigningIn && status !== null && (
            <p className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
              ログインしてもアプリに戻らない場合は{' '}
              <button
                type="button"
                onClick={() => { void handleResetRegistration(); }}
                disabled={isSigningOut}
                className="text-purple-600 dark:text-purple-300 hover:underline disabled:opacity-50"
              >
                端末の登録をリセット
              </button>
              {' '}してから、もう一度ログインしてください。
            </p>
          )}
        </>
      )}
      {notice && (
        <p className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']" role="status">{notice}</p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400 font-['Noto_Sans_JP']" role="alert">{error}</p>
      )}

      {/* ログイン完了の時点で利用者はまだブラウザにいる。戻ってきたときのクリックで読む前に閉じないよう、
          背景クリックでは閉じず「Got it」で閉じる */}
      <Modal
        isOpen={showWelcome}
        onClose={() => setShowWelcome(false)}
        title="You're using your ChatGPT plan"
        size="sm"
        closeOnBackdropClick={false}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-700 dark:text-gray-300">
            Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings.
          </p>
          <p className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
            このアプリでの生成は、ChatGPT プランの利用枠を使います。利用量の確認やアプリごとの上限の設定は、ChatGPT の設定画面（Manage usage）から行えます。
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleManageUsage}
              className="px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Manage usage
            </button>
            <button
              type="button"
              onClick={() => setShowWelcome(false)}
              className="px-4 py-2 text-sm rounded-lg bg-purple-600 text-white hover:bg-purple-700"
            >
              Got it
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
