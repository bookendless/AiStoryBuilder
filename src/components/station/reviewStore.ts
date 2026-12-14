/**
 * 分析の駅の、保存しない一時的な状態。
 * - 今の所見の並び（右パネルの相談などが、所見IDから中身を引けるように）
 * - いちばん新しい講評の結果（前回と比べて見せるため。講評そのものは project.evaluations に保存する）
 */
import { useSyncExternalStore } from 'react';
import type { FindingWithDone } from './reviewModel';

let findings: FindingWithDone[] = [];
/** 作品ID → 今回届いた講評のID */
const lastEval = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; listeners.forEach(l => l()); };

export function setFindingCache(list: FindingWithDone[]): void {
  findings = list;
}

export function getFinding(id: string): FindingWithDone | undefined {
  return findings.find(f => f.id === id);
}

export function setLastEvaluation(projectId: string, evaluationId: string | null): void {
  if (evaluationId) lastEval.set(projectId, evaluationId); else lastEval.delete(projectId);
  emit();
}

export function getLastEvaluation(projectId: string | undefined): string | undefined {
  return projectId ? lastEval.get(projectId) : undefined;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useLastEvaluation(projectId: string | undefined): string | undefined {
  useSyncExternalStore(subscribe, () => version, () => version);
  return getLastEvaluation(projectId);
}

/** 右パネルから、診断書の表示を切り替える（'chart' | 'table' | 'ai'） */
export const REVIEW_VIEW_EVENT = 'review:view';
/** 右パネルから、講評に読ませる所を選ぶ（'all' | 'synopsis' | 章ID） */
export const EVAL_TARGET_EVENT = 'review:eval-target';

export function requestEvaluationOf(projectId: string, target: string): void {
  try { sessionStorage.setItem(`review-target-${projectId}`, target); } catch { /* なくてよい */ }
  window.dispatchEvent(new CustomEvent('review:view', { detail: 'ai' }));
  window.dispatchEvent(new CustomEvent(EVAL_TARGET_EVENT, { detail: target }));
}
