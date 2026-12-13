/**
 * 構成のビート盤の、保存しない一時的な状態（段階ごとのAIの案・比べている構成案・一貫性の指摘）。
 * 駅を移っても消えないよう React の外に置く。作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import type { StageIssue } from './plotBoardModel';

export interface StageProposal {
  text: string;
  /** 「膨らませた案」など、案の出どころ */
  note: string;
}

export interface PlotBoardTemp {
  /** 段階キー → AIの案 */
  props: Record<string, StageProposal>;
  /** 盤の上で比べている構成案（受け取り箱の結果ID） */
  compareId: string | null;
  /** 比べている案のうち、採用した・捨てた段階キー */
  used: string[];
  /** 一貫性の確認の結果（確かめていなければ null） */
  issues: { structure: string; list: StageIssue[] } | null;
}

const EMPTY: PlotBoardTemp = { props: {}, compareId: null, used: [], issues: null };
const byProject = new Map<string, PlotBoardTemp>();
const listeners = new Set<() => void>();

export function getPlotBoardTemp(projectId: string | undefined): PlotBoardTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updatePlotBoardTemp(projectId: string, fn: (prev: PlotBoardTemp) => PlotBoardTemp): void {
  byProject.set(projectId, fn(getPlotBoardTemp(projectId)));
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePlotBoardTemp(projectId: string | undefined): PlotBoardTemp {
  return useSyncExternalStore(subscribe, () => getPlotBoardTemp(projectId), () => getPlotBoardTemp(projectId));
}

/** テスト用 */
export function resetPlotBoardTemp(): void {
  byProject.clear();
  listeners.forEach(l => l());
}
