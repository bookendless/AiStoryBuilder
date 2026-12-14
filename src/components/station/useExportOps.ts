/**
 * 書き出しの駅の書き込み。保存先は project.exportStation（整え方・投稿済み・付属品・記録）と、
 * 紹介文（project.description）、点検で直すときの章の本文。本文を変えるときは必ず「元に戻す」を出す。
 */
import { useCallback, useMemo } from 'react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import type { Project } from '../../types/project/project';
import { ExportPrefs, normalizePrefs } from './exportModel';

type Station = NonNullable<Project['exportStation']>;

export function useExportOps() {
  const { currentProject, updateProject } = useProject();
  const { showSuccess } = useToast();
  const pid = currentProject?.id;
  const savedPrefs = currentProject?.exportStation?.prefs;
  const prefs = useMemo(() => normalizePrefs(savedPrefs), [savedPrefs]);

  const patchStation = useCallback((fn: (s: Station) => Station, immediate = true) => {
    if (!pid) return;
    void updateProject(latest => ({ exportStation: fn(latest.exportStation ?? {}) }), immediate, pid);
  }, [pid, updateProject]);

  /** 整え方を変える（見本はすぐ変わる。保存は少し待ってから） */
  const setPrefs = useCallback((fn: (p: ExportPrefs) => ExportPrefs) => {
    patchStation(s => ({ ...s, prefs: fn(normalizePrefs(s.prefs)) as unknown as Record<string, unknown> }), false);
  }, [patchStation]);

  const withUndo = useCallback((message: string, undo: () => void) => {
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: undo } });
  }, [showSuccess]);

  const setPosted = useCallback((key: string, on: boolean, label: string) => {
    const before = currentProject?.exportStation?.posted?.[key];
    const apply = (v: string | undefined) => patchStation(s => {
      const posted = { ...(s.posted ?? {}) };
      if (v) posted[key] = v; else delete posted[key];
      return { ...s, posted };
    });
    apply(on ? new Date().toISOString() : undefined);
    withUndo(on ? `${label}を投稿済みにしました` : `${label}を「まだ」に戻しました`, () => apply(before));
  }, [currentProject?.exportStation?.posted, patchStation, withUndo]);

  const setCatchCopy = useCallback((text: string, message: string) => {
    const before = currentProject?.exportStation?.catchCopy ?? '';
    patchStation(s => ({ ...s, catchCopy: text }));
    withUndo(message, () => patchStation(s => ({ ...s, catchCopy: before })));
  }, [currentProject?.exportStation?.catchCopy, patchStation, withUndo]);

  const setTags = useCallback((tags: string[], message: string) => {
    const before = currentProject?.exportStation?.tags ?? [];
    patchStation(s => ({ ...s, tags }));
    withUndo(message, () => patchStation(s => ({ ...s, tags: before })));
  }, [currentProject?.exportStation?.tags, patchStation, withUndo]);

  const setDescription = useCallback((text: string, message: string) => {
    if (!pid) return;
    const before = currentProject?.description ?? '';
    void updateProject({ description: text }, true, pid);
    withUndo(message, () => void updateProject({ description: before }, true, pid));
  }, [pid, currentProject?.description, updateProject, withUndo]);

  const addHistory = useCallback((what: string) => {
    patchStation(s => ({ ...s, history: [{ at: new Date().toISOString(), what }, ...(s.history ?? [])].slice(0, 20) }));
  }, [patchStation]);

  /** 点検で本文を直す（章ごとに変える関数を渡す）。直した章の数を返す */
  const fixDrafts = useCallback((fix: (draft: string, chapterId: string) => string, message: string): number => {
    if (!currentProject || !pid) return 0;
    const before = new Map<string, string>();
    for (const ch of currentProject.chapters) {
      const next = fix(ch.draft ?? '', ch.id);
      if (next !== (ch.draft ?? '')) before.set(ch.id, ch.draft ?? '');
    }
    if (!before.size) return 0;
    void updateProject(latest => ({
      chapters: latest.chapters.map(ch => (before.has(ch.id) ? { ...ch, draft: fix(ch.draft ?? '', ch.id) } : ch)),
    }), true, pid);
    withUndo(message, () => void updateProject(latest => ({
      chapters: latest.chapters.map(ch => (before.has(ch.id) ? { ...ch, draft: before.get(ch.id) ?? '' } : ch)),
    }), true, pid));
    return before.size;
  }, [currentProject, pid, updateProject, withUndo]);

  return { prefs, setPrefs, setPosted, setCatchCopy, setTags, setDescription, addHistory, fixDrafts };
}
