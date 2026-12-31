/**
 * 書き出しの駅のAI（投稿の付属品）。どの結果も今の紹介文・キャッチコピー・タグを書き換えない。
 * 点線の案として出し、「これにする」を押したときだけ変わる。どれも押したときに1回だけ呼ぶ。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { PLOT_PROMPT_CAP } from '../../services/prompts/plot';
import { buildCatchPrompt, buildIntroPrompt, buildTagsPrompt, parseTags, parseTakes } from './exportModel';
import { updateExportTemp } from './exportStore';
import { noteRaw, useReadFailure } from './aiReadLog';

export const exportTaskKey = (pid: string, key: string) => `${pid}:export:${key}`;
export type ExportAiKey = 'intro' | 'catch' | 'tags';

const READ_ERROR = 'AIの返事を読み取れませんでした。もう一度試してください。';

export function useExportAI() {
  const { currentProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { showError } = useToast();
  const readFailed = useReadFailure('書き出し');
  const pid = currentProject?.id ?? '';

  const call = useCallback(async (prompt: string, signal: AbortSignal) => {
    const res = await aiService.generateContent({
      prompt,
      type: 'plot',
      settings,
      signal,
      maxPromptLength: PLOT_PROMPT_CAP,
      projectId: currentProject?.id,
      purpose: 'plan',
    });
    if (res.error) throw new Error(res.error);
    const out = res.content ?? '';
    noteRaw(out);
    return out;
  }, [settings, currentProject?.id]);

  const run = useCallback(async (key: ExportAiKey, label: string, body: (signal: AbortSignal) => Promise<void>) => {
    if (!isConfigured) {
      showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。');
      return;
    }
    if (!currentProject) return;
    const tk = exportTaskKey(currentProject.id, key);
    if (isKeyActive(tk)) return;
    const { id, signal } = startTask({ key: tk, label, step: 'export' });
    try {
      await body(signal);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : 'AIの案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [isConfigured, currentProject, isKeyActive, startTask, completeTask, showError]);

  /** 紹介文を3案 */
  const intro = useCallback((max: number) => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run('intro', '紹介文の案を考えています', async signal => {
      const list = parseTakes(await call(buildIntroPrompt(project, max), signal));
      if (signal.aborted) return;
      if (!list) { readFailed(READ_ERROR); return; }
      updateExportTemp(project.id, prev => ({ ...prev, intro: list }));
    });
  }, [currentProject, run, call, readFailed]);

  /** キャッチコピーを3案 */
  const catchCopy = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run('catch', 'キャッチコピーの案を考えています', async signal => {
      const list = parseTakes(await call(buildCatchPrompt(project), signal));
      if (signal.aborted) return;
      if (!list) { readFailed(READ_ERROR); return; }
      updateExportTemp(project.id, prev => ({ ...prev, catchCopy: list }));
    });
  }, [currentProject, run, call, readFailed]);

  /** タグの候補 */
  const tags = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    const current = project.exportStation?.tags ?? [];
    return run('tags', 'タグの候補を考えています', async signal => {
      const list = parseTags(await call(buildTagsPrompt(project, current), signal), current);
      if (signal.aborted) return;
      if (!list) { readFailed(READ_ERROR); return; }
      updateExportTemp(project.id, prev => ({ ...prev, tags: list.map(tag => ({ tag, on: false })) }));
    });
  }, [currentProject, run, call, readFailed]);

  const busy = (key: ExportAiKey) => !!pid && isKeyActive(exportTaskKey(pid, key));

  return { intro, catchCopy, tags, busy };
}
