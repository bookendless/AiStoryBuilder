import React, { useState, ReactNode, useMemo, useCallback, useEffect } from 'react';
import { AISettings } from '../types/ai';
import { getMaxOutputTokens, providerRequiresApiKey, isSubscriptionProvider, resolveRetiredModel } from '../services/providers';
import { encryptApiKey, encryptApiKeyAsync } from '../utils/securityUtils';
import { storageService } from '../services/storageService';
import { AIContext } from './useAI';

// ログ出力用: APIキー等の機密情報をマスクした設定オブジェクトを返す（CLAUDE.md: 機密はログに出さない）
const redactSettings = (s: Partial<AISettings>): Record<string, unknown> => {
  const apiKeys = s.apiKeys
    ? Object.fromEntries(Object.keys(s.apiKeys).map((k) => [k, '***']))
    : s.apiKeys;
  return { ...s, apiKey: s.apiKey ? '***' : s.apiKey, apiKeys };
};

// APIキーを暗号化する。AES-GCMに失敗したらレガシー方式、それも失敗したら例外を投げる。
// 平文の鍵を「暗号化済み」として保存しないため、どちらも失敗した場合に元の鍵を返してはならない。
const encryptApiKeyForStorage = async (key: string): Promise<string> => {
  try {
    return await encryptApiKeyAsync(key);
  } catch {
    console.error('Failed to encrypt API key with AES-GCM, falling back to legacy');
    return encryptApiKey(key);
  }
};

// 起動時の既定値用。暗号化できない環境変数の鍵は取り込まない
const encryptEnvApiKey = (key: string): string | undefined => {
  try {
    return encryptApiKey(key);
  } catch {
    console.error('環境変数のAPIキーを暗号化できなかったため読み込みません');
    return undefined;
  }
};

// 環境変数からデフォルト設定を取得
const getDefaultSettings = (): AISettings => {
  // 環境変数からAPIキーを取得
  const openaiKey = import.meta.env.VITE_OPENAI_API_KEY;
  const claudeKey = import.meta.env.VITE_CLAUDE_API_KEY;
  const geminiKey = import.meta.env.VITE_GEMINI_API_KEY;
  const grokKey = import.meta.env.VITE_GROK_API_KEY;
  const localEndpoint = import.meta.env.VITE_LOCAL_LLM_ENDPOINT;

  // 利用可能なAPIキーに基づいてデフォルトプロバイダーを決定
  let defaultProvider = 'openai';
  let defaultModel = 'gpt-5.4-mini';

  if (openaiKey) {
    defaultProvider = 'openai';
    defaultModel = 'gpt-5.4-mini';
  } else if (claudeKey) {
    defaultProvider = 'claude';
    defaultModel = 'claude-haiku-4-5-20251001';
  } else if (geminiKey) {
    defaultProvider = 'gemini';
    // 2.5系は過去の利用者に提供が絞られたため、新規ユーザーでも呼べる最新Flashを既定にする
    defaultModel = 'gemini-3.8-flash';
  } else if (grokKey) {
    defaultProvider = 'grok';
    defaultModel = 'grok-4.7';
  } else if (localEndpoint) {
    defaultProvider = 'local';
    defaultModel = 'local-model';
  }

  // apiKeysオブジェクトを構築（環境変数から）
  const apiKeys: Record<string, string> = {};
  const envKeys: Record<string, string | undefined> = {
    openai: openaiKey,
    claude: claudeKey,
    gemini: geminiKey,
    grok: grokKey,
  };
  for (const [provider, key] of Object.entries(envKeys)) {
    const encrypted = key ? encryptEnvApiKey(key) : undefined;
    if (encrypted) {
      apiKeys[provider] = encrypted;
    }
  }

  // localEndpointはユーザーが入力した値をそのまま保持
  // Androidエミュレータ対応のlocalhost→10.0.2.2変換はAPI呼び出し時に動的に行う（aiService.ts）
  return {
    provider: defaultProvider,
    model: defaultModel,
    temperature: 0.7,
    maxTokens: 3000,
    apiKey: openaiKey || claudeKey || geminiKey || grokKey || '', // 後方互換性のため、現在のプロバイダーのAPIキー
    apiKeys: Object.keys(apiKeys).length > 0 ? apiKeys : undefined, // プロバイダーごとのAPIキー
    localEndpoint: localEndpoint,
  };
};

const defaultSettings: AISettings = getDefaultSettings();

export const AIProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isStorageReady, setIsStorageReady] = useState(false);
  // settingsの最新値をrefで保持（updateSettingsの依存関係を減らすため）
  const getInitialSettings = (): AISettings => {
    // 初期状態は環境変数とlocalStorageの設定のみを使用（APIキーなし）
    // セキュアストレージからのAPIキーは非同期で読み込まれる
    try {
      const envSettings = getDefaultSettings();
      const saved = localStorage.getItem('ai-settings');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AISettings>;
        // 提供終了済みのモデルのままだと生成がすべて失敗するため、公式の後継へ読み替える
        if (parsed.provider && parsed.model) parsed.model = resolveRetiredModel(parsed.provider, parsed.model);
        // 保存値はモデルの「出力上限」で頭打ちにする。
        // 以前はコンテキスト長（最大2M）と比較していたため、事実上何も止めていなかった
        const modelMaxOutputTokens = getMaxOutputTokens(parsed.provider, parsed.model);

        return {
          ...envSettings,
          ...parsed,
          // APIキーは後で非同期で読み込まれるため、ここでは空にする
          apiKeys: undefined,
          apiKey: '',
          temperature: Number.isFinite(parsed.temperature) ? Math.max(0, Math.min(1, parsed.temperature!)) : envSettings.temperature,
          maxTokens: Math.max(100, Math.min(modelMaxOutputTokens, parsed.maxTokens || envSettings.maxTokens)),
        };
      }
      return { ...envSettings, apiKeys: undefined, apiKey: '' };
    } catch (error) {
      console.error('AI設定の読み込みエラー:', error);
      return { ...defaultSettings, apiKeys: undefined, apiKey: '' };
    }
  };

  const initialSettings = getInitialSettings();
  const settingsRef = React.useRef<AISettings>(initialSettings);
  const [settings, setSettingsState] = useState<AISettings>(initialSettings);

  // settingsの更新時にrefも更新
  const setSettings = useCallback((newSettings: AISettings | ((prev: AISettings) => AISettings)) => {
    setSettingsState(prev => {
      const updated = typeof newSettings === 'function' ? newSettings(prev) : newSettings;
      settingsRef.current = updated;
      return updated;
    });
  }, []);

  // アプリ起動時にセキュアストレージからAPIキーを読み込み、移行を実行
  useEffect(() => {
    const initializeStorage = async () => {
      try {
        // まずlocalStorageからの移行を実行
        await storageService.migrateFromLocalStorage();

        // セキュアストレージからAPIキーを読み込み
        const storedApiKeys = await storageService.loadApiKeys();

        if (storedApiKeys && Object.keys(storedApiKeys).length > 0) {
          console.log('Loading API keys from secure storage');
          setSettings(prev => {
            const currentProvider = prev.provider;
            const currentApiKey = currentProvider !== 'local' ? storedApiKeys[currentProvider] || '' : '';
            const updated = {
              ...prev,
              apiKeys: storedApiKeys,
              apiKey: currentApiKey,
            };
            settingsRef.current = updated;
            return updated;
          });
        } else {
          // セキュアストレージにない場合は環境変数から取得
          const envSettings = getDefaultSettings();
          if (envSettings.apiKeys && Object.keys(envSettings.apiKeys).length > 0) {
            console.log('Using API keys from environment variables');
            // 環境変数のAPIキーをセキュアストレージに保存
            await storageService.saveApiKeys(envSettings.apiKeys);
            setSettings(prev => {
              const updated = {
                ...prev,
                apiKeys: envSettings.apiKeys,
                apiKey: prev.provider !== 'local' && envSettings.apiKeys ?
                  envSettings.apiKeys[prev.provider] || '' : '',
              };
              settingsRef.current = updated;
              return updated;
            });
          }
        }

        setIsStorageReady(true);
        console.log('✅ Secure storage initialized');
      } catch (error) {
        console.error('Failed to initialize secure storage:', error);
        // フォールバック: localStorageから読み込み
        try {
          const saved = localStorage.getItem('ai-settings');
          if (saved) {
            const parsed = JSON.parse(saved) as Partial<AISettings>;
            const apiKeys = parsed.apiKeys || {};
            const currentApiKey = parsed.provider !== 'local' ?
              (parsed.provider ? apiKeys[parsed.provider] : undefined) || parsed.apiKey || '' : '';
            setSettings(prev => {
              const updated = {
                ...prev,
                apiKeys,
                apiKey: currentApiKey,
              };
              settingsRef.current = updated;
              return updated;
            });
          }
        } catch {
          console.error('Fallback to localStorage also failed');
        }
        setIsStorageReady(true);
      }
    };

    initializeStorage();
  }, [setSettings]);

  const updateSettings = useCallback(async (newSettings: Partial<AISettings>) => {
    // localEndpointはユーザーが入力した値をそのまま保存
    // Androidエミュレータ対応のlocalhost→10.0.2.2変換はAPI呼び出し時に動的に行う（aiService.ts）

    const updated = { ...settingsRef.current, ...newSettings };

    console.log('Updating AI settings:', {
      newSettings: redactSettings(newSettings),
      updated: redactSettings(updated)
    });

    // モデルが変更された場合、そのモデルの最大出力トークン数に合わせて調整
    if (newSettings.model || newSettings.provider) {
      const modelMaxOutputTokens = getMaxOutputTokens(updated.provider, updated.model);

      // 現在のmaxTokensが新しいモデルの出力上限を超えている場合は調整
      if (updated.maxTokens > modelMaxOutputTokens) {
        updated.maxTokens = modelMaxOutputTokens;
      }
    }

    // apiKeysオブジェクトを初期化（存在しない場合）
    if (!updated.apiKeys) {
      updated.apiKeys = {};
    }

    // APIキーが提供された場合、プロバイダーに応じてapiKeysに保存
    if (newSettings.apiKey !== undefined) {
      const provider = updated.provider;
      if (provider && providerRequiresApiKey(provider)) {
        // APIキーを暗号化してapiKeysに保存。失敗時は状態を変えずに例外を呼び出し元へ送出する
        const encryptedKey = await encryptApiKeyForStorage(newSettings.apiKey);
        updated.apiKeys = {
          ...updated.apiKeys,
          [provider]: encryptedKey,
        };
        // 後方互換性のため、apiKeyフィールドにも現在のプロバイダーのAPIキーを設定
        updated.apiKey = encryptedKey;
      }
    }

    // プロバイダーが変更された場合、apiKeysから現在のプロバイダーのAPIキーを取得
    if (newSettings.provider && newSettings.provider !== 'local') {
      const currentProviderKey = updated.apiKeys?.[newSettings.provider];
      if (currentProviderKey) {
        updated.apiKey = currentProviderKey;
      } else {
        // apiKeysに存在しない場合は、環境変数から取得を試みる
        const envKey =
          newSettings.provider === 'openai' ? import.meta.env.VITE_OPENAI_API_KEY :
            newSettings.provider === 'claude' ? import.meta.env.VITE_CLAUDE_API_KEY :
              newSettings.provider === 'gemini' ? import.meta.env.VITE_GEMINI_API_KEY :
                newSettings.provider === 'grok' ? import.meta.env.VITE_GROK_API_KEY :
                  '';
        if (envKey) {
          const encryptedEnvKey = await encryptApiKeyForStorage(envKey);
          updated.apiKeys = {
            ...updated.apiKeys,
            [newSettings.provider]: encryptedEnvKey,
          };
          updated.apiKey = encryptedEnvKey;
        } else {
          updated.apiKey = '';
        }
      }
    }

    console.log('Final settings to save:', redactSettings(updated));
    settingsRef.current = updated;
    setSettings(updated);

    // APIキーはセキュアストレージに保存
    if (updated.apiKeys && Object.keys(updated.apiKeys).length > 0) {
      try {
        await storageService.saveApiKeys(updated.apiKeys);
        console.log('API keys saved to secure storage');
      } catch (error) {
        console.error('Failed to save API keys to secure storage:', error);
      }
    }

    // APIキー以外の設定はlocalStorageに保存（後方互換性）
    const settingsWithoutKeys = {
      ...updated,
      apiKeys: undefined, // APIキーはlocalStorageに保存しない
      apiKey: '', // APIキーはlocalStorageに保存しない
    };
    localStorage.setItem('ai-settings', JSON.stringify(settingsWithoutKeys));
    console.log('Settings saved to localStorage (without API keys)');
  }, [setSettings]);

  const isConfigured = useMemo(() => Boolean(
    (settings.provider === 'openai' && (settings.apiKey || settings.apiKeys?.['openai'])) ||
    (settings.provider === 'claude' && (settings.apiKey || settings.apiKeys?.['claude'])) ||
    (settings.provider === 'gemini' && (settings.apiKey || settings.apiKeys?.['gemini'])) ||
    (settings.provider === 'grok' && (settings.apiKey || settings.apiKeys?.['grok'])) ||
    (settings.provider === 'local' && settings.localEndpoint) ||
    // サブスク枠のプロバイダーは API キーを持たない。ログイン状態は呼び出し時に判定してエラーで知らせる
    isSubscriptionProvider(settings.provider)
  ), [settings]);

  // レガシー形式のAPIキーを検出してログ出力
  useEffect(() => {
    if (!isStorageReady || !settings.apiKeys) return;

    // 現行形式は v3（永続ランダムシード）。v2 や平文はここで再暗号化対象として検出する。
    // 以前は v2 以外をレガシー扱いしていたため、最新の v3 キーまで毎回警告が出ていた。
    let hasLegacyKeys = false;
    for (const [, encryptedKey] of Object.entries(settings.apiKeys)) {
      if (encryptedKey && !encryptedKey.startsWith('v3:')) {
        hasLegacyKeys = true;
        break;
      }
    }

    if (hasLegacyKeys) {
      console.log('Legacy API keys detected. Keys will be re-encrypted with AES-GCM on next update.');
    }
  }, [isStorageReady, settings.apiKeys]);

  // コンテキストの値をメモ化（不要な再レンダリングを防止）
  const contextValue = useMemo(() => ({
    settings,
    updateSettings,
    isConfigured,
    isStorageReady,
  }), [settings, updateSettings, isConfigured, isStorageReady]);

  return (
    <AIContext.Provider value={contextValue}>
      {children}
    </AIContext.Provider>
  );
};
