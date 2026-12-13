/**
 * キャスト表の、保存しない一時的な状態（AIの案）。駅を移っても消えないよう React の外に置き、作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import type { CandidateChar, CastField, RelProposal, VoiceAnswer } from './castModel';

export interface CastTemp {
  /** 人物ID → 欄 → AIの案 */
  fields: Record<string, Partial<Record<CastField, { text: string; note: string }>>>;
  /** 役まわり・列のキー（slot:mentor / group:side）→ 人物の候補 */
  cands: Record<string, CandidateChar[]>;
  /** 関係の案 */
  rels: RelProposal[];
  /** 声の聞き比べの結果 */
  voice: { question: string; answers: VoiceAnswer[] } | null;
}

const EMPTY: CastTemp = { fields: {}, cands: {}, rels: [], voice: null };
const byProject = new Map<string, CastTemp>();
const listeners = new Set<() => void>();

export function getCastTemp(projectId: string | undefined): CastTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updateCastTemp(projectId: string, fn: (prev: CastTemp) => CastTemp): void {
  byProject.set(projectId, fn(getCastTemp(projectId)));
  listeners.forEach(l => l());
}

export function dropFieldProposal(projectId: string, charId: string, field: CastField): void {
  updateCastTemp(projectId, prev => {
    const mine = { ...(prev.fields[charId] ?? {}) };
    delete mine[field];
    return { ...prev, fields: { ...prev.fields, [charId]: mine } };
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useCastTemp(projectId: string | undefined): CastTemp {
  return useSyncExternalStore(subscribe, () => getCastTemp(projectId), () => getCastTemp(projectId));
}

/** テスト用 */
export function resetCastTemp(): void {
  byProject.clear();
  listeners.forEach(l => l());
}
