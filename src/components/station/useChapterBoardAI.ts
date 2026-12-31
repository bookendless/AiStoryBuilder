/**
 * 章立ての絵コンテのAI。段階ごとの章の案（盤の列に点線で出す）と、
 * 章立て全体の案（受け取り箱に届き、盤の上で比べてから取り込む）を作る。
 * 結果はどちらも今の章を書き換えない。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { usePendingResult, BoardPlanChapter } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { CHAPTER_PROMPT_CAP } from '../../services/prompts/chapter';
import { parseChapterList, ParsedChapter } from '../../services/chapter/parseChapterList';
import { buildChapterPlanPrompt } from '../../services/chapter/chapterPlanPrompt';
import type { Chapter } from '../../types/project/chapter';
import type { Project } from '../../types/project/project';
import {
  BoardStage,
  boardStages,
  extractStagesFromPlan,
  stageByPosition,
  stageLineInstruction,
  NO_STAGE,
  resolveCast,
} from './chapterBoardModel';
import { updateBoardTemp } from './chapterBoardStore';
import { noteRaw, useReadFailure } from './aiReadLog';

const toPlan = (c: ParsedChapter, stage: string): BoardPlanChapter => ({
  title: c.title,
  summary: c.summary,
  stage,
  setting: c.setting,
  mood: c.mood,
  keyEvents: c.keyEvents,
  characters: c.characters,
  knowledge: c.knowledge,
  foreshadowing: c.foreshadowing,
});

/** 案の1章を章にする。登場人物は名前で返ってくるので、作品の人物のIDに直す（見つからない名前は旧UIと同じく端役として名前で残す） */
export function chapterFromPlan(p: Project, g: BoardPlanChapter): Chapter {
  const ids = resolveCast(p, (g.characters ?? []).map(n => n.trim()).filter(Boolean))
    .map(({ entry, character }) => character?.id ?? entry);
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: g.title || '新しい章',
    summary: g.summary || '',
    stage: g.stage || undefined,
    characters: [...new Set(ids)],
    setting: g.setting || '',
    mood: g.mood || '',
    keyEvents: g.keyEvents ?? [],
    ...(g.knowledge ? { knowledge: g.knowledge } : {}),
    ...(g.foreshadowing ? { foreshadowing: g.foreshadowing } : {}),
  };
}

export function stageTaskKey(projectId: string, stageKey: string) {
  return `${projectId}:chapter:stage:${stageKey}`;
}
export function planTaskKey(projectId: string) {
  return `${projectId}:chapter:boardPlan`;
}

export function useChapterBoardAI() {
  const { currentProject, updateProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { proposeResult } = usePendingResult();
  const { showError } = useToast();
  const readFailed = useReadFailure('章立て');

  const call = useCallback(async (prompt: string, signal: AbortSignal) => {
    const res = await aiService.generateContent({
      prompt,
      type: 'chapter',
      settings,
      signal,
      maxPromptLength: CHAPTER_PROMPT_CAP,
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

  /** その段階に入る章の案を1〜2章、列に点線で出す */
  const proposeForStage = useCallback(async (stage: BoardStage) => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const has = project.chapters.some(c => c.stage === stage.key);
    const n = has ? 1 : 2;
    const { id, signal } = startTask({ key: stageTaskKey(project.id, stage.key), label: `「${stage.label}」の章を考えています`, step: 'chapter' });
    try {
      const prompt = buildChapterPlanPrompt(project, 'structure', stage.label) +
        `\n\n【この依頼について】構成の「${stage.label}」の段階に入る章だけを、${n}章だけ提案してください（出力制約の「最低4章以上」はこの依頼では守らなくてよい）。既存の章と内容を重ねないこと。`;
      const content = await call(prompt, signal);
      if (signal.aborted) return;
      const parsed = parseChapterList(content).slice(0, n);
      if (!parsed.length) {
        readFailed('AIの返事から章を読み取れませんでした。もう一度試してください。');
        return;
      }
      updateBoardTemp(project.id, prev => ({ ...prev, ghosts: { ...prev.ghosts, [stage.key]: parsed.map(c => toPlan(c, stage.key)) } }));
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '章の案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, readFailed]);

  /** 章立て全体の案。受け取り箱に届き、絵コンテの上で比べてから取り込む */
  const proposePlan = useCallback(async () => {
    if (!guard() || !currentProject) return;
    const project = currentProject;
    const stages = boardStages(project);
    const { id, signal } = startTask({ key: planTaskKey(project.id), label: '章立ての案を考えています', step: 'chapter' });
    try {
      const content = await call(buildChapterPlanPrompt(project, 'basic') + stageLineInstruction(stages), signal);
      if (signal.aborted) return;
      const parsed = parseChapterList(content);
      if (!parsed.length) {
        readFailed('AIの返事から章立てを読み取れませんでした。もう一度試してください。');
        return;
      }
      const named = extractStagesFromPlan(content, parsed.length, stages);
      const plan = parsed.map((c, i) => toPlan(c, named[i] !== NO_STAGE ? named[i] : stageByPosition(i, parsed.length, stages)));
      const stageName = (k: string) => stages.find(s => s.key === k)?.label ?? '段階未定';
      proposeResult({
        label: `AIの章立て案（${plan.length}章）`,
        projectId: project.id,
        preview: plan.map((g, i) => `${i + 1}. 【${stageName(g.stage)}】${g.title}\n   ${g.summary || '(概要なし)'}`).join('\n\n'),
        boardPlan: plan,
        applyLabel: '全部を今の章の後ろに足す',
        applySuccessMessage: '章立て案の章を足しました',
        onApply: () => {
          updateBoardTemp(project.id, prev => ({ ...prev, compareId: null, used: [] }));
          // 盤で1枚ずつ入れた章（同じ題）は、もう一度は足さない
          return updateProject(latest => {
            const titles = new Set(latest.chapters.map(c => c.title));
            return { chapters: [...latest.chapters, ...plan.filter(g => !titles.has(g.title)).map(g => chapterFromPlan(latest, g))] };
          }, false, project.id);
        },
      });
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : '章立ての案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, startTask, completeTask, call, showError, proposeResult, updateProject, readFailed]);

  return {
    proposeForStage,
    proposePlan,
    isStageBusy: (key: string) => !!currentProject && isKeyActive(stageTaskKey(currentProject.id, key)),
    isPlanBusy: !!currentProject && isKeyActive(planTaskKey(currentProject.id)),
  };
}

