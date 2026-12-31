/**
 * あらすじの段落レールのAI。どの結果も今の文章を書き換えない。
 * - 段落ごとの案：その段落の下に点線で出し、置き換える・捨てるを選ぶ
 * - あらすじ全体の案：受け取り箱に届き、レールの上で段階ごとに比べる
 * - 段階への振り分け直し：文章は変えず、段落の段階だけ「仮」で入れ替える（元に戻せる）
 * - 伏線の候補：段落の下に波線で出し、押すと伏線トラッカーに入る
 * どれも押したときに1回だけ呼ぶ。画面を開き直しても送り直さない。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { usePendingResult } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { SYNOPSIS_PROMPT_CAP } from '../../services/prompts/synopsis';
import type { Project } from '../../types/project/project';
import { parseStageText, readStageFields, stagesOf, structureOf } from './plotBoardModel';
import {
  PARA_NOTE,
  ParaMode,
  RailPara,
  WHOLE_LABEL,
  WholeMode,
  buildAssignPrompt,
  buildForeshadowPrompt,
  buildParaPrompt,
  buildWholePrompt,
  parseAssign,
  parseForeshadow,
  railFromAssign,
  railOf,
  railPatch,
  splitSentences,
} from './synopsisRailModel';
import { newKey, paraKey, updateSynopsisRailTemp } from './synopsisRailStore';
import { noteRaw, useReadFailure } from './aiReadLog';

export const paraTaskKey = (pid: string, key: string) => `${pid}:synopsis2:${key}`;
export const wholeTaskKey = (pid: string) => `${pid}:synopsis2:whole`;
export const assignTaskKey = (pid: string) => `${pid}:synopsis2:assign`;
export const fsTaskKey = (pid: string) => `${pid}:synopsis2:fs`;

/** あらすじ案を段階ごとに入れる（案のある段階は、その段階の段落を案の1段落に入れ替える） */
export function applySynopsisPlan(latest: Project, fields: Record<string, string>, keys?: readonly string[]): Partial<Project> {
  const stages = stagesOf(structureOf(latest));
  const take = (keys ?? Object.keys(fields)).filter(k => fields[k]?.trim() && stages.some(s => s.key === k));
  const rail = railOf(latest).filter(p => !(p.stage && take.includes(p.stage)));
  take.forEach(k => rail.push({ text: fields[k].trim(), stage: k, tentative: false }));
  return railPatch(latest, rail);
}

export function useSynopsisRailAI(target: number) {
  const { currentProject, updateProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { proposeResult } = usePendingResult();
  const { showError, showSuccess } = useToast();
  const readFailed = useReadFailure('あらすじ');

  const call = useCallback(async (prompt: string, signal: AbortSignal) => {
    const res = await aiService.generateContent({
      prompt,
      type: 'synopsis',
      settings,
      signal,
      maxPromptLength: SYNOPSIS_PROMPT_CAP,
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

  /** 1つの段落の案。index はレールの位置。空の段階に新しく書くときは stage を渡す */
  const proposePara = useCallback(async (where: { index: number } | { stage: string }, mode: ParaMode) => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const rail = railOf(project);
    const key = 'index' in where ? paraKey(where.index) : newKey(where.stage);
    if ('index' in where && !rail[where.index]) return;
    const { id, signal } = startTask({ key: paraTaskKey(project.id, key), label: 'あらすじの段落を考えています', step: 'synopsis' });
    try {
      const content = await call(buildParaPrompt(project, rail, where, mode, target), signal);
      if (signal.aborted) return;
      const text = parseStageText(content);
      if (!text) {
        readFailed('AIの返事を読み取れませんでした。もう一度試してください。');
        return;
      }
      updateSynopsisRailTemp(project.id, prev => ({ ...prev, props: { ...prev.props, [key]: { text, note: PARA_NOTE[mode] } } }));
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, target, readFailed]);

  /** あらすじ全体の案。受け取り箱に届き、レールの上で段階ごとに比べる */
  const proposeWhole = useCallback(async (mode: WholeMode) => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const s = structureOf(project);
    const stages = stagesOf(s);
    const { id, signal } = startTask({ key: wholeTaskKey(project.id), label: `${WHOLE_LABEL[mode]}を考えています`, step: 'synopsis' });
    try {
      const content = await call(buildWholePrompt(project, railOf(project), mode, target), signal);
      if (signal.aborted) return;
      const fields = readStageFields(content, stages);
      if (!Object.keys(fields).length) {
        readFailed('AIの返事からあらすじを読み取れませんでした。もう一度試してください。');
        return;
      }
      proposeResult({
        label: WHOLE_LABEL[mode],
        projectId: project.id,
        preview: stages.filter(st => fields[st.key]).map(st => `【${st.label}】\n${fields[st.key]}`).join('\n\n'),
        synopsisPlan: { structure: s, fields },
        applyLabel: '全部をこの案にする',
        applySuccessMessage: 'あらすじ案を反映しました',
        onApply: () => {
          updateSynopsisRailTemp(project.id, prev => (prev.compareId ? { ...prev, compareId: null, used: [] } : prev));
          return updateProject(latest => applySynopsisPlan(latest, fields), true, project.id);
        },
      });
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : 'あらすじ案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, proposeResult, updateProject, target, readFailed]);

  /** AIで段階に振り分け直す。文章は変えない。段落が段階より少なければ文の単位で振り分ける */
  const reassign = useCallback(async () => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const stages = stagesOf(structureOf(project));
    const rail = railOf(project).filter(p => p.text.trim());
    if (!rail.length) return;
    const bySentence = rail.length < stages.length;
    const units = bySentence ? splitSentences(rail.map(p => p.text.trim()).join('')) : rail.map(p => p.text.trim());
    const { id, signal } = startTask({ key: assignTaskKey(project.id), label: 'あらすじを段階に振り分けています', step: 'synopsis' });
    try {
      const content = await call(buildAssignPrompt(project, units), signal);
      if (signal.aborted) return;
      const keys = parseAssign(content, units.length, stages);
      if (!keys) {
        readFailed('AIの返事を読み取れませんでした。もう一度試してください。');
        return;
      }
      const next: RailPara[] = railFromAssign(units, keys, bySentence);
      const before = { synopsis: project.synopsis, synopsisStages: project.synopsisStages };
      updateSynopsisRailTemp(project.id, prev => ({ ...prev, props: {} }));
      await updateProject(latest => railPatch(latest, next), true, project.id);
      showSuccess('AIが段階に振り分けました（仮）。違うところは段落ごとに選び直してください', 7000, {
        action: { label: '元に戻す', onClick: () => void updateProject(before, true, project.id) },
      });
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '振り分けられませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, showSuccess, updateProject, readFailed]);

  /** 伏線の候補を拾う */
  const pickForeshadow = useCallback(async () => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    if (!project.synopsis?.trim()) return;
    const { id, signal } = startTask({ key: fsTaskKey(project.id), label: '伏線の候補を拾っています', step: 'synopsis' });
    try {
      const content = await call(buildForeshadowPrompt(project), signal);
      if (signal.aborted) return;
      const list = parseForeshadow(content, project.synopsis);
      if (!list) {
        readFailed('AIの返事を読み取れませんでした。もう一度試してください。');
        return;
      }
      updateSynopsisRailTemp(project.id, prev => ({ ...prev, fs: list }));
      showSuccess(list.length ? `伏線になりそうな語句を${list.length}か所拾いました。波線を押すと伏線トラッカーに入ります` : '伏線になりそうな語句は見つかりませんでした');
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '伏線の候補を拾えませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, showSuccess, readFailed]);

  const pid = currentProject?.id ?? '';
  return {
    proposePara,
    proposeWhole,
    reassign,
    pickForeshadow,
    isParaBusy: (key: string) => !!pid && isKeyActive(paraTaskKey(pid, key)),
    isWholeBusy: !!pid && isKeyActive(wholeTaskKey(pid)),
    isAssignBusy: !!pid && isKeyActive(assignTaskKey(pid)),
    isFsBusy: !!pid && isKeyActive(fsTaskKey(pid)),
  };
}
