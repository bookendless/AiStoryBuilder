/**
 * 右の相棒パネル（章の「選択中」）から章立ての画面への頼みごと。
 * 章の書き換え・AI強化・履歴などの処理と確認の窓は章立ての画面が持っているので、そちらに頼む。
 */
import type { Chapter } from '../../types/project/chapter';

export type ChapterCommand =
  | { action: 'update'; id: string; patch: Partial<Chapter> }
  | { action: 'move'; id: string; stage: string }
  | { action: 'shift'; id: string; dir: -1 | 1 }
  | { action: 'enhance' | 'refreshSummary' | 'history' | 'splitDraft' | 'insertBefore' | 'delete' | 'write'; id: string };

export const CHAPTER_COMMAND_EVENT = 'chapter:command';

export function sendChapterCommand(cmd: ChapterCommand): void {
  window.dispatchEvent(new CustomEvent<ChapterCommand>(CHAPTER_COMMAND_EVENT, { detail: cmd }));
}
