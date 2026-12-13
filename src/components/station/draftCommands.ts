/**
 * 新UIの執筆の駅から、草案のAI機能（DraftAssistantPanel が持つ生成の仕組み）を呼ぶための約束事。
 *
 * 新UIでは DraftAssistantPanel を右パネルではなく執筆の駅の中に置き、
 * 見出し行の「AIで下書き」や選んだ文のボタンは、ここのイベントで頼む。
 * 一括下書きの進み具合は、ここの小さな入れ物に置いて、確認の窓とボタンが読む。
 */
import { useSyncExternalStore } from 'react';
import type { Project } from '../../types/project/project';

export type RewriteDirection = 'natural' | 'shorter' | 'richer' | 'calmer';

export const REWRITE_DIRECTIONS: { id: RewriteDirection; label: string; instruction: string }[] = [
  { id: 'natural', label: 'ととのえる', instruction: '意味と出来事を変えずに、文章を読みやすく自然に整えてください。' },
  { id: 'richer', label: '情景を足す', instruction: '出来事を変えずに、五感の描写や情景を少し足してください。長さは元の1.5倍程度まで。' },
  { id: 'shorter', label: '短く', instruction: '意味を保ったまま、元の7割程度の長さに引き締めてください。' },
  { id: 'calmer', label: '感情を抑える', instruction: '感情の説明を減らし、行動や仕草で伝える抑えた書き方にしてください。' },
];

export type DraftCommand =
  | { action: 'generate'; chapterId: string }
  | { action: 'continue'; chapterId: string }
  | { action: 'rewrite'; chapterId: string; start: number; end: number; text: string; direction: RewriteDirection }
  | { action: 'bulk'; chapterIds: string[] }
  | { action: 'bulkStop' };

export const DRAFT_COMMAND_EVENT = 'draft:command';

export function sendDraftCommand(command: DraftCommand): void {
  window.dispatchEvent(new CustomEvent<DraftCommand>(DRAFT_COMMAND_EVENT, { detail: command }));
}

// ---------------------------------------------------------------------------
// 一括下書きの進み具合
// ---------------------------------------------------------------------------

export interface BulkProgress {
  /** 作る章（前から順） */
  ids: string[];
  /** 作り終えた章 */
  done: string[];
  /** 作っている章 */
  current: string | null;
  running: boolean;
  /** 「この章で止める」を押した */
  stopping: boolean;
  /** 途中で止まった理由（失敗や中止） */
  error?: string;
}

const IDLE: BulkProgress = { ids: [], done: [], current: null, running: false, stopping: false };
let progress: BulkProgress = IDLE;
const listeners = new Set<() => void>();

export function getBulkProgress(): BulkProgress {
  return progress;
}

export function setBulkProgress(next: BulkProgress | ((prev: BulkProgress) => BulkProgress)): void {
  progress = typeof next === 'function' ? next(progress) : next;
  listeners.forEach(l => l());
}

export function resetBulkProgress(): void {
  setBulkProgress(IDLE);
}

export function useBulkProgress(): BulkProgress {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getBulkProgress,
    getBulkProgress,
  );
}

/** 書き直しの指示文。AIには「書き直した部分だけ」を返させる */
export function buildRewritePrompt(args: {
  projectTitle: string;
  chapterTitle: string;
  before: string;
  target: string;
  after: string;
  direction: RewriteDirection;
  style?: string;
}): string {
  const dir = REWRITE_DIRECTIONS.find(d => d.id === args.direction) ?? REWRITE_DIRECTIONS[0];
  return [
    `あなたは小説の推敲を手伝う編集者です。作品「${args.projectTitle}」の章「${args.chapterTitle}」の一部を書き直します。`,
    args.style ? `【文体】${args.style}` : '',
    '【直前の文脈（書き直さない）】',
    args.before || '（なし）',
    '【書き直す部分】',
    args.target,
    '【直後の文脈（書き直さない）】',
    args.after || '（なし）',
    '【指示】',
    dir.instruction,
    '人物の口調・呼び方・視点・時制は前後の文脈に合わせてください。前後の文脈に書かれていない新しい事実は足さないでください。',
    '出力は、書き直した部分の本文だけにしてください。説明・見出し・引用符・前後の文脈は出力しないでください。',
  ].filter(Boolean).join('\n');
}

/** 草案の有無と物語状態の確定 */
export type ChapterState = 'empty' | 'draft' | 'confirmed';

export function chapterStates(project: Project): Record<string, ChapterState> {
  const memory = project.narrativeMemory;
  const confirmed = new Set(memory?.enabled ? memory.records.map(r => r.chapterId) : []);
  return Object.fromEntries(
    project.chapters.map(c => [c.id, !c.draft?.trim() ? 'empty' : confirmed.has(c.id) ? 'confirmed' : 'draft']),
  );
}

