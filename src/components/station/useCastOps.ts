/**
 * キャスト表の書き込み。人物と関係の変更はどれも「元に戻す」付きのお知らせを出す。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import type { Character, CharacterRelationship } from '../../types/project/character';
import type { Project } from '../../types/project/project';
import { generateUUID } from '../../utils/securityUtils';
import { CastGroup, LinkInput, applyLink, removePair } from './castModel';

export function useCastOps() {
  const { currentProject, updateProject } = useProject();
  const { showSuccess } = useToast();
  const pid = currentProject?.id;

  /** 人物と関係を変え、数秒「元に戻す」を出す */
  const change = useCallback((fn: (latest: Project) => Partial<Pick<Project, 'characters' | 'relationships'>>, message: string) => {
    if (!currentProject || !pid) return;
    const before = { characters: currentProject.characters, relationships: currentProject.relationships };
    void updateProject(latest => fn(latest), true, pid);
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: () => void updateProject(before, true, pid) } });
  }, [currentProject, pid, updateProject, showSuccess]);

  /** 打ちながらの書き込み（お知らせは出さない） */
  const editChar = useCallback((id: string, patch: Partial<Character>) => {
    if (!pid) return;
    void updateProject(latest => ({ characters: latest.characters.map(c => (c.id === id ? { ...c, ...patch } : c)) }), false, pid);
  }, [pid, updateProject]);

  const setChar = useCallback((id: string, patch: Partial<Character>, message: string) =>
    change(latest => ({ characters: latest.characters.map(c => (c.id === id ? { ...c, ...patch } : c)) }), message), [change]);

  /** 人物を列に置く。before を渡すと、その人の前に並べる */
  const placeChar = useCallback((id: string, group: CastGroup, beforeId: string | null, message: string) =>
    change(latest => {
      const c = latest.characters.find(x => x.id === id);
      if (!c) return {};
      const rest = latest.characters.filter(x => x.id !== id);
      const at = beforeId ? rest.findIndex(x => x.id === beforeId) : -1;
      const moved = { ...c, castGroup: group };
      if (at < 0) rest.push(moved); else rest.splice(at, 0, moved);
      return { characters: rest };
    }, message), [change]);

  const addChar = useCallback((init: Partial<Character>, message: string): string => {
    const id = generateUUID();
    const c: Character = { id, name: '', role: '', appearance: '', personality: '', background: '', ...init };
    change(latest => ({ characters: [...latest.characters, c] }), message);
    return id;
  }, [change]);

  /** 何人かをまとめて足す（元に戻すも1回で） */
  const addChars = useCallback((inits: Partial<Character>[], message: string): string[] => {
    const list: Character[] = inits.map(init => ({ id: generateUUID(), name: '', role: '', appearance: '', personality: '', background: '', ...init }));
    change(latest => ({ characters: [...latest.characters, ...list] }), message);
    return list.map(c => c.id);
  }, [change]);

  /** 人物を消す（その人の関係も一緒に。元に戻せる） */
  const removeChar = useCallback((id: string, name: string) =>
    change(latest => ({
      characters: latest.characters.filter(c => c.id !== id),
      relationships: (latest.relationships ?? []).filter(r => r.from !== id && r.to !== id),
    }), `${name || '人物'}を消しました`), [change]);

  const link = useCallback((input: LinkInput, message: string) =>
    change(latest => ({ relationships: applyLink(latest.relationships ?? [], input) }), message), [change]);

  const unlink = useCallback((x: string, y: string, message: string) =>
    change(latest => ({ relationships: removePair(latest.relationships ?? [], x, y) }), message), [change]);

  const setRelations = useCallback((fn: (list: CharacterRelationship[]) => CharacterRelationship[], message: string) =>
    change(latest => ({ relationships: fn(latest.relationships ?? []) }), message), [change]);

  return { editChar, setChar, placeChar, addChar, addChars, removeChar, link, unlink, setRelations };
}
