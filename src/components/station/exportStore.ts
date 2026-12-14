/**
 * 書き出しの駅の、保存しない一時的な状態（AIの案・この画面でコピーした話）。
 * 駅を移っても消えないよう React の外に置き、作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import { stripMarks, type KitTake } from './exportModel';

export interface ExportTemp {
  /** 紹介文の案（点線） */
  intro: KitTake[] | null;
  /** キャッチコピーの案（点線） */
  catchCopy: KitTake[] | null;
  /** タグの候補（押して選ぶ） */
  tags: { tag: string; on: boolean }[] | null;
  /** この画面で本文をコピーした話のキー */
  copied: Record<string, true>;
}

const EMPTY: ExportTemp = { intro: null, catchCopy: null, tags: null, copied: {} };
const byProject = new Map<string, ExportTemp>();
const listeners = new Set<() => void>();

export function getExportTemp(projectId: string | undefined): ExportTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updateExportTemp(projectId: string, fn: (prev: ExportTemp) => ExportTemp): void {
  byProject.set(projectId, fn(getExportTemp(projectId)));
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useExportTemp(projectId: string | undefined): ExportTemp {
  return useSyncExternalStore(subscribe, () => getExportTemp(projectId), () => getExportTemp(projectId));
}

/** 相棒パネルから見本の章を切り替える */
export const EXPORT_SAMPLE_EVENT = 'export:sample-chapter';

export function showExportSample(chapterId: string): void {
  window.dispatchEvent(new CustomEvent<string>(EXPORT_SAMPLE_EVENT, { detail: chapterId }));
}

/** クリップボードへ（見本の印は外す）。うまくいったら true */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(stripMarks(text));
    return true;
  } catch {
    return false;
  }
}

/** 本文をコピーした話に「コピー済み」を付ける（保存しない） */
export function markCopied(projectId: string, key: string): void {
  updateExportTemp(projectId, prev => ({ ...prev, copied: { ...prev.copied, [key]: true } }));
}
