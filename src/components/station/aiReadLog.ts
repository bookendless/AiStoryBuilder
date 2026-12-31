/**
 * 新UIの駅で、AIの返事を読み取れなかったときの記録。
 * 返事の生の文を最後の10件だけブラウザに残し、お知らせの「返事をコピー」から貼り付けて報告できるようにする。
 * AIは呼ばない。作品のデータにも入れない。
 */
import { useCallback, useSyncExternalStore } from 'react';
import { useToast } from '../useToast';

export interface ReadFailure {
  at: string;
  /** どの駅のどの操作か */
  where: string;
  message: string;
  raw: string;
}

const KEY = 'station-ai-read-failures';
const MAX = 10;
const RAW_MAX = 20000;
const listeners = new Set<() => void>();
let lastRaw = '';
let cache: ReadFailure[] | null = null;

/** いちばん新しいAIの返事を覚えておく（読み取りに失敗したときに記録する） */
export function noteRaw(raw: string): void {
  lastRaw = raw;
}

export function loadReadFailures(): ReadFailure[] {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    cache = Array.isArray(v) ? (v as ReadFailure[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function save(list: ReadFailure[]) {
  cache = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 残せなくてもお知らせは出す */ }
  listeners.forEach(l => l());
}

export function recordReadFailure(where: string, message: string, raw = lastRaw): ReadFailure {
  const f: ReadFailure = { at: new Date().toISOString(), where, message, raw: raw.slice(0, RAW_MAX) };
  save([f, ...loadReadFailures()].slice(0, MAX));
  return f;
}

export function clearReadFailures(): void {
  save([]);
}

/** 報告用の文（貼り付けてもらう） */
export function readFailureReport(list: ReadFailure[]): string {
  return list.map(f => `■ ${new Date(f.at).toLocaleString('ja-JP')}｜${f.where}\n${f.message}\n--- AIの返事 ---\n${f.raw || '（空の返事）'}`).join('\n\n');
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useReadFailures(): ReadFailure[] {
  return useSyncExternalStore(subscribe, loadReadFailures, loadReadFailures);
}

/** 読み取れなかったときのお知らせ。返事を記録し、「返事をコピー」を付ける */
export function useReadFailure(station: string) {
  const { showError } = useToast();
  return useCallback((message: string, action?: string) => {
    const f = recordReadFailure(action ? `${station}・${action}` : station, message);
    showError(message, 12000, {
      action: {
        label: '返事をコピー',
        onClick: () => { void navigator.clipboard?.writeText(readFailureReport([f])).catch(() => undefined); },
      },
    });
  }, [station, showError]);
}
