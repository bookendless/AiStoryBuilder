/**
 * あらすじの段落レールの、保存しない一時的な状態（段落ごとのAIの案・比べているあらすじ案・伏線の候補）。
 * 駅を移っても消えないよう React の外に置く。作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import type { FsCandidate } from './synopsisRailModel';

export interface ParaProposal {
  text: string;
  note: string;
}

export interface SynopsisRailTemp {
  /** `p:段落の位置` または `new:段階キー`（空の段階に書いてもらった段落）→ AIの案 */
  props: Record<string, ParaProposal>;
  /** レールの上で比べているあらすじ案（受け取り箱の結果ID） */
  compareId: string | null;
  /** 比べている案のうち、入れ替えた・見送った段階キー */
  used: string[];
  /** 拾った伏線の候補（拾っていなければ null） */
  fs: FsCandidate[] | null;
}

const EMPTY: SynopsisRailTemp = { props: {}, compareId: null, used: [], fs: null };
const byProject = new Map<string, SynopsisRailTemp>();
const listeners = new Set<() => void>();

export const paraKey = (index: number) => `p:${index}`;
export const newKey = (stage: string) => `new:${stage}`;

export function getSynopsisRailTemp(projectId: string | undefined): SynopsisRailTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updateSynopsisRailTemp(projectId: string, fn: (prev: SynopsisRailTemp) => SynopsisRailTemp): void {
  byProject.set(projectId, fn(getSynopsisRailTemp(projectId)));
  listeners.forEach(l => l());
}

/** 段落の並びが変わったら、位置で覚えている案は外す（空の段階への案は残す） */
export function dropParaProposals(projectId: string): void {
  updateSynopsisRailTemp(projectId, prev => {
    const props = Object.fromEntries(Object.entries(prev.props).filter(([k]) => !k.startsWith('p:')));
    return { ...prev, props };
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSynopsisRailTemp(projectId: string | undefined): SynopsisRailTemp {
  return useSyncExternalStore(subscribe, () => getSynopsisRailTemp(projectId), () => getSynopsisRailTemp(projectId));
}

/** テスト用 */
export function resetSynopsisRailTemp(): void {
  byProject.clear();
  listeners.forEach(l => l());
}

// ---------------------------------------------------------------------------
// 文字数の目安（作品をまたいで覚える）
// ---------------------------------------------------------------------------

const TARGET_KEY = 'synopsis-target';
const targetListeners = new Set<() => void>();
let target: number | null = null;

export function getSynopsisTarget(): number {
  if (target === null) {
    let v = 1200;
    try { v = Number(localStorage.getItem(TARGET_KEY)) || 1200; } catch { /* 既定のまま */ }
    target = [500, 1200, 2000].includes(v) ? v : 1200;
  }
  return target;
}

export function setSynopsisTarget(v: number): void {
  target = v;
  try { localStorage.setItem(TARGET_KEY, String(v)); } catch { /* 保存できなくても切り替える */ }
  targetListeners.forEach(l => l());
}

export function useSynopsisTarget(): number {
  return useSyncExternalStore(
    l => { targetListeners.add(l); return () => targetListeners.delete(l); },
    getSynopsisTarget,
    getSynopsisTarget,
  );
}
