/**
 * 物語の種の駅のAI。どの結果も今の欄を書き換えない（点線の案として出し、入れたときだけ変わる）。
 * どれも押したときに1回だけ呼ぶ。画面を開き直しても送り直さない。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { PLOT_PROMPT_CAP } from '../../services/prompts/plot';
import {
  ONE_LABEL,
  OneMode,
  SeedKey,
  buildAltsPrompt,
  buildDiagPrompt,
  buildOnePrompt,
  buildPolishPrompt,
  buildSeedsPrompt,
  fieldOf,
  filledCount,
  parseAlts,
  parseDiag,
  parseOne,
  parseSeeds,
} from './seedModel';
import { updateSeedTemp } from './seedStore';
import { noteRaw, useReadFailure } from './aiReadLog';

export const seedTaskKey = (pid: string, key: string) => `${pid}:seed:${key}`;
/** 欄ごとの作業のキー（3案・直す案は同じ欄で同時に走らせない） */
export const fieldTaskKey = (k: SeedKey) => `field:${k}`;

const READ_ERROR = 'AIの返事を読み取れませんでした。もう一度試してください。';

export function useSeedAI() {
  const { currentProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { showError } = useToast();
  const readFailed = useReadFailure('物語の種');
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

  const run = useCallback(async (key: string, label: string, body: (signal: AbortSignal) => Promise<void>) => {
    if (!isConfigured) {
      showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。');
      return;
    }
    if (!currentProject) return;
    const tk = seedTaskKey(currentProject.id, key);
    if (isKeyActive(tk)) return;
    const { id, signal } = startTask({ key: tk, label, step: 'plot1' });
    try {
      await body(signal);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : 'AIの案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [isConfigured, currentProject, isKeyActive, startTask, completeTask, showError]);

  /** 1欄の案を3つ、違う方向で */
  const alts = useCallback((k: SeedKey) => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run(fieldTaskKey(k), `「${fieldOf(k).label}」の案を考えています`, async signal => {
      const list = parseAlts(await call(buildAltsPrompt(project, k), signal));
      if (signal.aborted) return;
      if (!list) { readFailed(READ_ERROR); return; }
      updateSeedTemp(project.id, prev => {
        const props = { ...prev.props };
        delete props[k];
        return { ...prev, alts: { ...prev.alts, [k]: list }, props };
      });
    });
  }, [currentProject, run, call, readFailed]);

  /** 1欄を直す案を1つ */
  const one = useCallback((k: SeedKey, mode: OneMode, note?: string) => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run(fieldTaskKey(k), `「${fieldOf(k).label}」の${ONE_LABEL[mode]}を考えています`, async signal => {
      const text = parseOne(await call(buildOnePrompt(project, k, mode, note), signal));
      if (signal.aborted) return;
      if (!text) { readFailed(READ_ERROR); return; }
      updateSeedTemp(project.id, prev => ({ ...prev, props: { ...prev.props, [k]: { dir: ONE_LABEL[mode], text } } }));
    });
  }, [currentProject, run, call, readFailed]);

  /** 種の強さ（5つの見方を1回で） */
  const diagnose = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    if (!filledCount(project.plot)) { showError('欄が全部空いています。どれか一つ書いてから診てもらえます。'); return Promise.resolve(); }
    return run('diag', '種の強さを診ています', async signal => {
      const rows = parseDiag(await call(buildDiagPrompt(project), signal));
      if (signal.aborted) return;
      if (!rows) { readFailed(READ_ERROR); return; }
      updateSeedTemp(project.id, prev => ({ ...prev, diag: rows }));
    });
  }, [currentProject, run, call, showError, readFailed]);

  /** 企画を3案まるごと */
  const wholeSeeds = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run('seeds', '企画の3案を考えています', async signal => {
      const plans = parseSeeds(await call(buildSeedsPrompt(project), signal));
      if (signal.aborted) return;
      if (!plans) { readFailed(READ_ERROR); return; }
      updateSeedTemp(project.id, prev => ({ ...prev, seeds: plans, used: {} }));
    });
  }, [currentProject, run, call, readFailed]);

  /** 一文企画書を磨く */
  const polish = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run('polish', '一文企画書を磨いています', async signal => {
      const text = parseOne(await call(buildPolishPrompt(project), signal));
      if (signal.aborted) return;
      if (!text) { readFailed(READ_ERROR); return; }
      updateSeedTemp(project.id, prev => ({ ...prev, logline: text }));
    });
  }, [currentProject, run, call, readFailed]);

  const busy = (key: string) => !!pid && isKeyActive(seedTaskKey(pid, key));
  const fieldBusy = (k: SeedKey) => busy(fieldTaskKey(k));

  return { alts, one, diagnose, wholeSeeds, polish, busy, fieldBusy };
}
