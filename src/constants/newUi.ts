import { useEffect, useState, useCallback } from 'react';

/**
 * 新UI（路線図ナビ＋駅ごとの道具パネル）の試験的な切り替え。
 * localStorage に保存し、同じ画面内の別コンポーネントへはカスタムイベントで知らせる。
 *
 * 作り直しが済むまで封印中（2026-12-31）。切り替えの入口を出さず、以前オンにした
 * 設定が残っていても旧UIで開く。開発時に見るときだけ VITE_NEW_UI=true で起動する。
 */
export const NEW_UI_AVAILABLE = import.meta.env.VITE_NEW_UI === 'true';

const STORAGE_KEY = 'new_ui_enabled';
const CHANGE_EVENT = 'newui:change';

export function isNewUiEnabled(): boolean {
  if (!NEW_UI_AVAILABLE) return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setNewUiEnabled(enabled: boolean): void {
  if (!NEW_UI_AVAILABLE) return;
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // 保存できなくても画面内の切り替えは行う
  }
  window.dispatchEvent(new CustomEvent<boolean>(CHANGE_EVENT, { detail: enabled }));
}

export function useNewUi(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(isNewUiEnabled);

  useEffect(() => {
    const handler = (e: Event) => setEnabled((e as CustomEvent<boolean>).detail);
    window.addEventListener(CHANGE_EVENT, handler);
    return () => window.removeEventListener(CHANGE_EVENT, handler);
  }, []);

  const update = useCallback((value: boolean) => setNewUiEnabled(value), []);
  return [enabled, update];
}
