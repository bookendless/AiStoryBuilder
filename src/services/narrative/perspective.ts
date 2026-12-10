/**
 * 人物ごとの記憶（視点限定の物語状態）
 *
 * 承認済みの物語状態から、指定した人物が「指定した章の終了時点で」知っている範囲だけを取り出す。
 * 出来事は knownBy（目撃・伝聞・推測）と isPublic（周知）で判定する。knownBy を持たない旧データの
 * 出来事は、関連人物（characterIds）に含まれる人物だけが目撃したものとして扱う（legacy）。
 * 人物が知らない出来事は件数だけを返し、内容は返さない。
 */
import type { Project } from '../../types/project';
import type { AccessMode, NarrativeField, NarrativeValue, PastEvent } from '../../types/narrative';
import { deriveNarrativeState } from './state';

export type PerspectiveMode = AccessMode | 'public' | 'legacy';
export interface PerspectiveEvent { event: PastEvent; mode: PerspectiveMode; fromCharacterId?: string }
export interface Perspective {
  /**
   * ok: 指定章まで承認済み / partial: 途中の章が未承認のため手前の章の時点まで /
   * unavailable: 承認済みの章がない / off: 物語状態管理が無効
   */
  status: 'ok' | 'partial' | 'unavailable' | 'off';
  characterId: string;
  requestedChapterId: string;
  /** 記憶の時点（この章の終了時点）。unavailable / off では undefined */
  throughChapterId?: string;
  /** partial のとき、未承認で止まった章 */
  blockedChapterId?: string;
  events: PerspectiveEvent[];
  fields: Partial<Record<NarrativeField, NarrativeValue[]>>;
  /** この人物が知らない出来事の件数（内容は返さない） */
  hiddenCount: number;
}

/** 出来事をその人物が知っているか、どの経路で知ったか。知らなければ null */
export function accessFor(event: PastEvent, characterId: string): { mode: PerspectiveMode; fromCharacterId?: string } | null {
  if (event.isPublic) return { mode: 'public' };
  if (event.knownBy) {
    const access = event.knownBy.find(a => a.characterId === characterId);
    return access ? { mode: access.mode, fromCharacterId: access.fromCharacterId } : null;
  }
  return event.characterIds.includes(characterId) ? { mode: 'legacy' } : null;
}

export function derivePerspective(project: Project, characterId: string, chapterId: string): Perspective {
  const base = { characterId, requestedChapterId: chapterId, events: [], fields: {}, hiddenCount: 0 };
  if (!project.narrativeMemory?.enabled) return { ...base, status: 'off' };
  const index = project.chapters.findIndex(c => c.id === chapterId);
  if (index < 0) return { ...base, status: 'unavailable' };
  const result = deriveNarrativeState(project, project.chapters[index + 1]?.id);
  let throughIndex = index;
  let status: Perspective['status'] = 'ok';
  if (result.blockedChapterId) {
    const blockedIndex = project.chapters.findIndex(c => c.id === result.blockedChapterId);
    if (blockedIndex === 0 || blockedIndex < 0) return { ...base, status: 'unavailable', blockedChapterId: result.blockedChapterId };
    throughIndex = blockedIndex - 1;
    status = 'partial';
  }
  const events: PerspectiveEvent[] = [];
  let hiddenCount = 0;
  for (const event of result.state.events) {
    const access = accessFor(event, characterId);
    if (access) events.push({ event, ...access });
    else hiddenCount++;
  }
  const fields = Object.prototype.hasOwnProperty.call(result.state.characters, characterId) ? result.state.characters[characterId] : {};
  return {
    ...base, status, events, fields, hiddenCount,
    throughChapterId: project.chapters[throughIndex].id,
    ...(status === 'partial' ? { blockedChapterId: result.blockedChapterId } : {}),
  };
}
