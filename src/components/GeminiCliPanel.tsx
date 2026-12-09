import React, { useCallback, useState } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import { getGeminiCliUsage, refreshGeminiCliModels } from '../services/cliProviderService';
import type { GeminiCliModelInfo } from '../services/providers/geminiCli';

interface GeminiCliPanelProps {
  /** モデル一覧を取得し直したとき。設定画面側で選択中のモデルを合わせるのに使う */
  onModelsChanged: (models: GeminiCliModelInfo[]) => void;
}

/**
 * Antigravity CLI（agy）の準備の案内と、モデル一覧・利用状況の取得。
 * どちらも agy を起動するだけで、利用枠は消費しない。
 */
export const GeminiCliPanel: React.FC<GeminiCliPanelProps> = ({ onModelsChanged }) => {
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isLoadingUsage, setIsLoadingUsage] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [usage, setUsage] = useState('');

  const loadModels = useCallback(async () => {
    setIsLoadingModels(true);
    setError('');
    setNotice('');
    try {
      const models = await refreshGeminiCliModels();
      onModelsChanged(models);
      setNotice(`${models.length} 件のモデルを読み込みました`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsLoadingModels(false);
    }
  }, [onModelsChanged]);

  const loadUsage = useCallback(async () => {
    setIsLoadingUsage(true);
    setError('');
    try {
      setUsage(await getGeminiCliUsage());
    } catch (e) {
      setUsage('');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsLoadingUsage(false);
    }
  }, []);

  const buttonClass = "inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed font-['Noto_Sans_JP']";

  return (
    <div className="mt-4 p-4 rounded-lg bg-gray-50 dark:bg-gray-700/50 space-y-3">
      <p className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
        事前に Antigravity CLI をインストールし、ターミナルで <code className="px-1 rounded bg-gray-200 dark:bg-gray-600">agy</code> を一度起動して Google アカウントでログインしてください。
        アプリはログイン情報に触れず、agy をそのまま呼び出します。
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={loadModels} disabled={isLoadingModels} className={buttonClass}>
          <RefreshCw className={`w-4 h-4 ${isLoadingModels ? 'animate-spin' : ''}`} aria-hidden="true" />
          {isLoadingModels ? '取得中...' : '使えるモデルの一覧を更新'}
        </button>
        <button type="button" onClick={loadUsage} disabled={isLoadingUsage} className={buttonClass}>
          <Gauge className="w-4 h-4" aria-hidden="true" />
          {isLoadingUsage ? '確認中...' : '利用状況を確認'}
        </button>
      </div>
      {notice && <p className="text-sm text-green-700 dark:text-green-400 font-['Noto_Sans_JP']">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 font-['Noto_Sans_JP'] whitespace-pre-wrap">{error}</p>}
      {usage && (
        <pre className="max-h-48 overflow-auto text-xs p-2 rounded bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{usage}</pre>
      )}
    </div>
  );
};
