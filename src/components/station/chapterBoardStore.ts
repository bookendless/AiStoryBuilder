/**
 * 章立ての絵コンテの、保存しない一時的な状態（AIの段階ごとの案・比べている章立て案）。
 * 駅を移っても消えないよう React の外に置く。作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import type { BoardPlanChapter } from '../../contexts/usePendingResult';

export interface BoardTemp {
  /** 段階キー → AIの段階ごとの案 */
  ghosts: Record<string, BoardPlanChapter[]>;
  /** 盤の上で比べている章立て案（受け取り箱の結果ID） */
  compareId: string | null;
  /** 比べている案のうち、盤に入れた・捨てた章の番号 */
  used: number[];
}

const EMPTY: BoardTemp = { ghosts: {}, compareId: null, used: [] };
const byProject = new Map<string, BoardTemp>();
const listeners = new Set<() => void>();

export function getBoardTemp(projectId: string | undefined): BoardTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updateBoardTemp(projectId: string, fn: (prev: BoardTemp) => BoardTemp): void {
  byProject.set(projectId, fn(getBoardTemp(projectId)));
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useBoardTemp(projectId: string | undefined): BoardTemp {
  return useSyncExternalStore(subscribe, () => getBoardTemp(projectId), () => getBoardTemp(projectId));
}

/** テスト用 */
export function resetBoardTemp(): void {
  byProject.clear();
  listeners.forEach(l => l());
}
