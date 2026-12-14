/**
 * 新UIの「選択中」。作業台で選んだもの（人物・本文の一部）を1つだけ覚え、
 * 右の相棒パネルがそれを見て、詳しい情報と使える道具を出す。
 *
 * どの画面からでも読み書きできるよう、React の外に置く小さな入れ物にしている。
 * 作品を開き直したり駅を移ったりしたら clearStationSelection() で外す。
 */
import { useSyncExternalStore } from 'react';

export type StationSelection =
  | { kind: 'character'; id: string }
  | { kind: 'chapter'; id: string }
  | { kind: 'stage'; key: string }
  /** あらすじの段落レールの段落（レールの上の位置） */
  | { kind: 'paragraph'; index: number }
  /** 物語の種の問い（project.plot の欄の名前） */
  | { kind: 'seedField'; key: string }
  /** 分析の駅の診断書の所見 */
  | { kind: 'finding'; id: string }
  | { kind: 'text'; chapterId: string; text: string; start: number; end: number }
  | null;

let current: StationSelection = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(l => l());
}

export function getStationSelection(): StationSelection {
  return current;
}

export function setStationSelection(next: StationSelection): void {
  if (sameSelection(current, next)) return;
  current = next;
  emit();
}

export function clearStationSelection(): void {
  setStationSelection(null);
}

export function sameSelection(a: StationSelection, b: StationSelection): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'character' && b.kind === 'character') return a.id === b.id;
  if (a.kind === 'chapter' && b.kind === 'chapter') return a.id === b.id;
  if (a.kind === 'stage' && b.kind === 'stage') return a.key === b.key;
  if (a.kind === 'paragraph' && b.kind === 'paragraph') return a.index === b.index;
  if (a.kind === 'seedField' && b.kind === 'seedField') return a.key === b.key;
  if (a.kind === 'finding' && b.kind === 'finding') return a.id === b.id;
  if (a.kind === 'text' && b.kind === 'text') {
    return a.chapterId === b.chapterId && a.start === b.start && a.end === b.end && a.text === b.text;
  }
  return false;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStationSelection(): StationSelection {
  return useSyncExternalStore(subscribe, getStationSelection, getStationSelection);
}

// ---------------------------------------------------------------------------
// 相棒パネルの表示を外から切り替える（例：「人物に聞く」で AI相談 を開く）
// ---------------------------------------------------------------------------

export type CompanionMode = 'next' | 'sel' | 'ai' | 'memo';

export const COMPANION_EVENT = 'station:companion';

export interface CompanionRequest {
  mode: CompanionMode;
  /** AI相談 で、開いたらすぐ送る質問 */
  ask?: string;
}

export function requestCompanion(req: CompanionRequest): void {
  window.dispatchEvent(new CustomEvent<CompanionRequest>(COMPANION_EVENT, { detail: req }));
}

// ---------------------------------------------------------------------------
// 選んだ本文への操作（相棒パネル → 執筆の駅）
// ---------------------------------------------------------------------------

export type TextAction = 'rewrite' | 'proofread' | 'ask';

export const TEXT_ACTION_EVENT = 'station:text-action';

export function requestTextAction(action: TextAction): void {
  window.dispatchEvent(new CustomEvent<TextAction>(TEXT_ACTION_EVENT, { detail: action }));
}
