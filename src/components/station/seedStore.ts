/**
 * 物語の種の駅の、保存しない一時的な状態（AIの案）。駅を移っても消えないよう React の外に置き、作品ごとに分ける。
 */
import { useSyncExternalStore } from 'react';
import type { DiagRow, SeedAlt, SeedKey, SeedPlan } from './seedModel';
import { requestCompanion, setStationSelection } from './selection';

export interface SeedTemp {
  /** 欄 → 違う方向の案（3つ） */
  alts: Partial<Record<SeedKey, SeedAlt[]>>;
  /** 欄 → いま見ている案（点線で出す。入れるまで欄は変えない） */
  props: Partial<Record<SeedKey, SeedAlt>>;
  /** 種の強さ */
  diag: DiagRow[] | null;
  /** 企画の3案 */
  seeds: SeedPlan[] | null;
  /** 3案から入れた欄（`${案の番号}:${欄}`） */
  used: Record<string, true>;
  /** AIが磨いた一文企画書 */
  logline: string | null;
}

const EMPTY: SeedTemp = { alts: {}, props: {}, diag: null, seeds: null, used: {}, logline: null };
const byProject = new Map<string, SeedTemp>();
const listeners = new Set<() => void>();

export function getSeedTemp(projectId: string | undefined): SeedTemp {
  return (projectId && byProject.get(projectId)) || EMPTY;
}

export function updateSeedTemp(projectId: string, fn: (prev: SeedTemp) => SeedTemp): void {
  byProject.set(projectId, fn(getSeedTemp(projectId)));
  listeners.forEach(l => l());
}

/** 欄の案を出す（点線） */
export function showSeedProposal(projectId: string, key: SeedKey, alt: SeedAlt): void {
  updateSeedTemp(projectId, prev => ({ ...prev, props: { ...prev.props, [key]: alt } }));
}

/** 欄の案と、3つの案の並びを片付ける */
export function clearSeedProposal(projectId: string, key: SeedKey, withAlts = false): void {
  updateSeedTemp(projectId, prev => {
    const props = { ...prev.props };
    delete props[key];
    const alts = { ...prev.alts };
    if (withAlts) delete alts[key];
    return { ...prev, props, alts };
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSeedTemp(projectId: string | undefined): SeedTemp {
  return useSyncExternalStore(subscribe, () => getSeedTemp(projectId), () => getSeedTemp(projectId));
}

/** テスト用 */
export function resetSeedTemp(): void {
  byProject.clear();
  listeners.forEach(l => l());
}

/** 問いを選び、右の相棒パネル（選択中）に出す。focus なら欄に入って見える所まで送る */
export function selectSeedField(key: SeedKey, focus = false): void {
  setStationSelection({ kind: 'seedField', key });
  requestCompanion({ mode: 'sel' });
  if (!focus) return;
  requestAnimationFrame(() => {
    const t = document.querySelector<HTMLTextAreaElement>(`textarea[data-seed="${key}"]`);
    if (!t) return;
    t.focus({ preventScroll: true });
    t.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}
