/**
 * 物語の種の書き込み。保存先は今までと同じ project.plot の6欄と、作品の紹介文（project.description）。
 * AIの案や例を入れたときは「元に戻す」付きのお知らせを出す。打ちながらの書き込みは出さない。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import type { Project } from '../../types/project/project';
import type { SeedKey } from './seedModel';

export function useSeedOps() {
  const { currentProject, updateProject } = useProject();
  const { showSuccess } = useToast();
  const pid = currentProject?.id;

  /** 打ちながらの書き込み */
  const editField = useCallback((k: SeedKey, v: string) => {
    if (!pid) return;
    void updateProject(latest => ({ plot: { ...latest.plot, [k]: v } }), false, pid);
  }, [pid, updateProject]);

  /** 欄をまとめて変え、数秒「元に戻す」を出す */
  const setFields = useCallback((patch: Partial<Record<SeedKey, string>>, message: string) => {
    if (!currentProject || !pid) return;
    const before: Partial<Record<SeedKey, string>> = {};
    for (const k of Object.keys(patch) as SeedKey[]) before[k] = currentProject.plot?.[k] ?? '';
    void updateProject(latest => ({ plot: { ...latest.plot, ...patch } }), true, pid);
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: () => void updateProject(latest => ({ plot: { ...latest.plot, ...before } }), true, pid) } });
  }, [currentProject, pid, updateProject, showSuccess]);

  const setDescription = useCallback((text: string, message: string) => {
    if (!currentProject || !pid) return;
    const before: Pick<Project, 'description'> = { description: currentProject.description ?? '' };
    void updateProject({ description: text }, true, pid);
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: () => void updateProject(before, true, pid) } });
  }, [currentProject, pid, updateProject, showSuccess]);

  return { editField, setFields, setDescription };
}
