/**
 * 構成のビート盤のAI。どの結果も今の内容を書き換えない。
 * - 段階ごとの案：その段階の下に点線で出し、採用・後ろに足す・捨てるを選ぶ
 * - 全段階の案・移し替え案・推定した構成：受け取り箱に届き、盤の上で段階ごとに比べる
 * - 一貫性の確認：段階ごとの指摘として盤に出し、指摘ごとに直し案をもらえる
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { usePendingResult } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { PLOT_PROMPT_CAP } from '../../services/prompts/plot';
import { IMPORT_SYSTEM_PROMPT } from '../../services/prompts/import';
import { buildStructureInferencePrompt } from '../../services/prompts/plotStructure';
import { getInputCharBudget } from '../../services/summarization/tokenBudget';
import {
  INFER_STRUCTURE_PROMPT_CAP,
  buildStructureCatalog,
  buildChapterDigest,
  parseStructureInference,
} from '../../services/plotStructure/inferStructure';
import type { Project } from '../../types/project/project';
import { STRUCTURE_LABELS, StructureKey } from './chapterBoardModel';
import {
  StageExtra,
  StageMode,
  buildCheckPrompt,
  buildMigrationPrompt,
  buildPlanPrompt,
  buildStagePrompt,
  parseCheck,
  parseStageText,
  readStageFields,
  stagesOf,
  structureOf,
  tensionShifts,
} from './plotBoardModel';
import { getPlotBoardTemp, updatePlotBoardTemp } from './plotBoardStore';
import { noteRaw, useReadFailure } from './aiReadLog';

const NOTE: Record<StageMode, string> = {
  write: 'AIの案',
  expand: '膨らませた案',
  shorten: '短くした案',
  alt: '別の案',
  fromEnding: '結末から書いた案',
  backward: '次の段階から逆算した案',
  tension: '起伏に合わせた案',
  fix: '指摘に合わせて直した案',
};

export const stageTaskKey = (pid: string, key: string) => `${pid}:plot2:stage:${key}`;
export const planTaskKey = (pid: string) => `${pid}:plot2:plan`;
export const checkTaskKey = (pid: string) => `${pid}:plot2:check`;
export const inferTaskKey = (pid: string) => `${pid}:plot2:infer`;

/** 構成案を作品に入れる（その枠組みに切り替え、案のある段階だけ書き換える） */
export function applyPlotPlan(latest: Project, structure: string, fields: Record<string, string>): Partial<Project> {
  return { plot: { ...latest.plot, structure: structure as StructureKey, ...fields } };
}

export function usePlotBoardAI() {
  const { currentProject, updateProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { proposeResult } = usePendingResult();
  const { showError, showSuccess } = useToast();
  const readFailed = useReadFailure('構成');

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

  const guard = useCallback(() => {
    if (!isConfigured) {
      showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。');
      return false;
    }
    return !!currentProject;
  }, [isConfigured, currentProject, showError]);

  /** 1つの段階の案。結果はその段階の下に点線で出る */
  const proposeStage = useCallback(async (key: string, mode: StageMode, extra?: StageExtra) => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const s = structureOf(project);
    const stage = stagesOf(s).find(x => x.key === key);
    if (!stage) return;
    const { id, signal } = startTask({ key: stageTaskKey(project.id, key), label: `「${stage.label}」を考えています`, step: 'plot2' });
    try {
      const content = await call(buildStagePrompt(project, s, key, mode, extra), signal);
      if (signal.aborted) return;
      const text = parseStageText(content);
      if (!text) {
        readFailed('AIの返事を読み取れませんでした。もう一度試してください。');
        return;
      }
      updatePlotBoardTemp(project.id, prev => ({ ...prev, props: { ...prev.props, [key]: { text, note: NOTE[mode] } } }));
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, readFailed]);

  /** 受け取り箱に構成案を届ける。compare なら届いたらすぐ盤の上で比べる */
  const deliver = useCallback((project: Project, structure: StructureKey, fields: Record<string, string>, label: string, compare: boolean) => {
    const stages = stagesOf(structure);
    const rid = proposeResult({
      label,
      projectId: project.id,
      preview: stages.filter(st => fields[st.key]).map(st => `【${st.label}】\n${fields[st.key]}`).join('\n\n'),
      plotPlan: { structure, fields },
      applyLabel: '全部をこの案にする',
      applySuccessMessage: '構成案を反映しました',
      onApply: () => {
        updatePlotBoardTemp(project.id, prev => (prev.compareId ? { ...prev, compareId: null, used: [] } : prev));
        return updateProject(latest => applyPlotPlan(latest, structure, fields), true, project.id);
      },
    });
    if (compare) updatePlotBoardTemp(project.id, prev => ({ ...prev, compareId: rid, used: [] }));
  }, [proposeResult, updateProject]);

  /** 全段階の構成案 */
  const proposePlan = useCallback(async (reverse: boolean) => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const s = structureOf(project);
    const { id, signal } = startTask({ key: planTaskKey(project.id), label: '構成案を考えています', step: 'plot2' });
    try {
      const content = await call(buildPlanPrompt(project, s, reverse), signal);
      if (signal.aborted) return;
      const fields = readStageFields(content, stagesOf(s));
      if (!Object.keys(fields).length) {
        readFailed('AIの返事から構成を読み取れませんでした。もう一度試してください。');
        return;
      }
      deliver(project, s, fields, `${reverse && project.plot?.ending?.trim() ? '結末から逆算した' : 'AIの'}構成案（${STRUCTURE_LABELS[s]}）`, false);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '構成案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, deliver, readFailed]);

  /** 今の枠組みの内容を、別の枠組みへ移し替えた案。届いたら盤の上で比べる */
  const migrate = useCallback(async (project: Project, from: StructureKey, to: StructureKey) => {
    if (!guard()) return;
    const { id, signal } = startTask({ key: planTaskKey(project.id), label: `${STRUCTURE_LABELS[to]}への移し替え案を考えています`, step: 'plot2' });
    try {
      const content = await call(buildMigrationPrompt(project, from, to), signal);
      if (signal.aborted) return;
      const fields = readStageFields(content, stagesOf(to));
      if (!Object.keys(fields).length) {
        readFailed('AIの返事から構成を読み取れませんでした。もう一度試してください。');
        return;
      }
      deliver(project, to, fields, `${STRUCTURE_LABELS[from]}からの移し替え案（${STRUCTURE_LABELS[to]}）`, true);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '移し替え案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, startTask, completeTask, call, showError, deliver, readFailed]);

  /** あらすじと章から、近い枠組みと各段階の内容を推定する（忠実抽出） */
  const infer = useCallback(async () => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const { id, signal } = startTask({ key: inferTaskKey(project.id), label: '構成を推定しています', step: 'plot2' });
    try {
      const budget = getInputCharBudget(settings, INFER_STRUCTURE_PROMPT_CAP);
      const synopsis = (project.synopsis || '').slice(0, Math.floor(budget * 0.5));
      const prompt = buildStructureInferencePrompt({
        synopsis,
        theme: project.plot?.theme || '',
        setting: project.plot?.setting || '',
        chaptersDigest: buildChapterDigest(project.chapters, Math.max(500, budget - synopsis.length)),
        structureCatalog: buildStructureCatalog(),
      });
      const res = await aiService.generateContent({
        prompt,
        type: 'plot',
        systemPrompt: IMPORT_SYSTEM_PROMPT,
        settings: { ...settings, temperature: Math.min(settings.temperature, 0.2) },
        maxPromptLength: INFER_STRUCTURE_PROMPT_CAP,
        signal,
        projectId: project.id,
        purpose: 'plan',
      });
      if (signal.aborted) return;
      if (res.error) throw new Error(res.error);
      noteRaw(res.content ?? '');
      const r = parseStructureInference(res.content ?? '');
      if (!r || !Object.keys(r.fields).length) {
        readFailed('AIの返事から構成を読み取れませんでした。もう一度試してください。');
        return;
      }
      deliver(project, r.structure as StructureKey, r.fields, `推定した構成（${STRUCTURE_LABELS[r.structure as StructureKey]}）${r.reason ? `：${r.reason}` : ''}`, false);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '構成を推定できませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, settings, startTask, completeTask, showError, deliver, readFailed]);

  /** 一貫性の確認。段階ごとの指摘として盤に出す */
  const check = useCallback(async () => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const s = structureOf(project);
    const { id, signal } = startTask({ key: checkTaskKey(project.id), label: '一貫性を確かめています', step: 'plot2' });
    try {
      const content = await call(buildCheckPrompt(project, s), signal);
      if (signal.aborted) return;
      const list = parseCheck(content, stagesOf(s));
      if (!list) {
        readFailed('AIの返事を読み取れませんでした。もう一度試してください。');
        return;
      }
      updatePlotBoardTemp(project.id, prev => ({ ...prev, issues: { structure: s, list } }));
      if (!list.length) showSuccess('一貫性を確かめました：気になる点はありません');
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '一貫性を確かめられませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, showSuccess, readFailed]);

  /** 曲線を動かした段階に、起伏に合わせた書き直し案を出す。動かした段階がなければ false */
  const fitTension = useCallback((): boolean => {
    if (!currentProject) return false;
    const shifts = tensionShifts(currentProject, structureOf(currentProject));
    if (!shifts.length) return false;
    shifts.forEach(x => void proposeStage(x.key, 'tension', { up: x.up, level: x.level }));
    return true;
  }, [currentProject, proposeStage]);

  const pid = currentProject?.id ?? '';
  return {
    proposeStage,
    proposePlan,
    migrate,
    infer,
    check,
    fitTension,
    isStageBusy: (key: string) => !!pid && isKeyActive(stageTaskKey(pid, key)),
    isPlanBusy: !!pid && isKeyActive(planTaskKey(pid)),
    isCheckBusy: !!pid && isKeyActive(checkTaskKey(pid)),
    isInferBusy: !!pid && isKeyActive(inferTaskKey(pid)),
    /** 一貫性の指摘（今の枠組みのものだけ） */
    issuesFor: (p: Project) => {
      const t = getPlotBoardTemp(p.id).issues;
      return t && t.structure === structureOf(p) ? t.list : null;
    },
  };
}
