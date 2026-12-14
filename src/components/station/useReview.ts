/**
 * 分析の駅の、所見の組み立て・「直した」の書き込み・AIの講評。
 * 所見は保存されている記録と本文から毎回組み立てる（AIなし）。AIを呼ぶのは「講評してもらう」を押したときだけ。
 */
import { useCallback, useMemo } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { computeProjectQualityMetrics } from '../../services/metrics/projectMetrics';
import type { EvaluationMode, EvaluationStrictness, SavedEvaluation } from '../../types/evaluation';
import type { Project } from '../../types/project/project';
import { generateUUID } from '../../utils/securityUtils';
import { FindingWithDone, buildFindings, evaluationTarget, modeLabel } from './reviewModel';
import { setFindingCache, setLastEvaluation } from './reviewStore';
import { openChapterInDraft, requestOpenTool, requestStep } from './stationModel';
import type { FindingAction } from './reviewModel';
import { useReadFailure } from './aiReadLog';

/** 本文の計測（AIなし）。本文が変わったときだけ測り直す */
export function useMetrics(p: Project | null) {
  const chapters = p?.chapters;
  return useMemo(() => computeProjectQualityMetrics(chapters ?? []), [chapters]);
}

export function useFindings(): { findings: FindingWithDone[]; metrics: ReturnType<typeof computeProjectQualityMetrics> } {
  const { currentProject } = useProject();
  const metrics = useMetrics(currentProject);
  const p = currentProject;
  const findings = useMemo(
    () => (p ? buildFindings(p, metrics, p.reviewMarks ?? {}) : []),
    // 所見に関わる記録だけを見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [metrics, p?.consistencyReports, p?.foreshadowings, p?.emotionMap, p?.evaluations, p?.reviewMarks, p?.chapters],
  );
  setFindingCache(findings);
  return { findings, metrics };
}

/** 所見から開く */
export function runFindingAction(projectId: string, a: FindingAction): void {
  if (a.kind === 'draft') openChapterInDraft(projectId, a.chapterId);
  else if (a.kind === 'tool') requestOpenTool(a.tool);
  else requestStep(a.step);
}

export function useReviewOps() {
  const { currentProject, updateProject } = useProject();
  const { showSuccess } = useToast();
  const pid = currentProject?.id;

  /** 整合性の指摘の状態を変える（最新のレポートの中で） */
  const setIssueStatus = useCallback((issueId: string, status: 'open' | 'resolved' | 'ignored') => (latest: Project) => ({
    consistencyReports: (latest.consistencyReports ?? []).map(r => (r.issues.some(i => i.id === issueId)
      ? { ...r, issues: r.issues.map(i => (i.id === issueId ? { ...i, status } : i)) }
      : r)),
  }), []);

  const markDone = useCallback((f: FindingWithDone) => {
    if (!pid) return;
    if (f.doneBy === 'consistency' && f.issueId) {
      const id = f.issueId;
      void updateProject(setIssueStatus(id, 'resolved'), true, pid);
      showSuccess('指摘を「解決済み」にしました', 7000, { action: { label: '元に戻す', onClick: () => void updateProject(setIssueStatus(id, 'open'), true, pid) } });
      return;
    }
    if (f.doneBy !== 'mark') return;
    void updateProject(latest => ({ reviewMarks: { ...(latest.reviewMarks ?? {}), [f.id]: new Date().toISOString() } }), true, pid);
    showSuccess('「直した」にしました。次にAIで点検したときに確かめられます', 7000, {
      action: {
        label: '元に戻す',
        onClick: () => void updateProject(latest => {
          const next = { ...(latest.reviewMarks ?? {}) };
          delete next[f.id];
          return { reviewMarks: next };
        }, true, pid),
      },
    });
  }, [pid, updateProject, showSuccess, setIssueStatus]);

  const unmark = useCallback((f: FindingWithDone) => {
    if (!pid) return;
    void updateProject(latest => {
      const next = { ...(latest.reviewMarks ?? {}) };
      delete next[f.id];
      return { reviewMarks: next };
    }, true, pid);
  }, [pid, updateProject]);

  /** 整合性の指摘を見送る（直さない） */
  const ignore = useCallback((f: FindingWithDone) => {
    if (!pid || !f.issueId) return;
    const id = f.issueId;
    void updateProject(setIssueStatus(id, 'ignored'), true, pid);
    showSuccess('指摘を見送りました', 7000, { action: { label: '元に戻す', onClick: () => void updateProject(setIssueStatus(id, 'open'), true, pid) } });
  }, [pid, updateProject, showSuccess, setIssueStatus]);

  return { markDone, unmark, ignore };
}

export const evalTaskKey = (pid: string) => `${pid}:review:evaluate`;

export function useReviewAI() {
  const { currentProject, updateProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { showError, showSuccess } = useToast();
  const readFailed = useReadFailure('分析');
  const pid = currentProject?.id ?? '';

  /** 講評してもらい、そのまま保存する（押したときに1回だけ） */
  const evaluate = useCallback(async (mode: EvaluationMode, strictness: EvaluationStrictness, target: string) => {
    const p = currentProject;
    if (!p) return;
    if (!isConfigured) { showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。'); return; }
    const t = evaluationTarget(p, target);
    if (!t.content.trim()) { showError(`${t.title}に、読ませる文章がまだありません`); return; }
    const key = evalTaskKey(p.id);
    if (isKeyActive(key)) return;
    const { id } = startTask({ key, label: `${modeLabel(mode)}の講評を受けています`, step: 'review' });
    try {
      const result = await aiService.evaluateStory({
        mode,
        content: t.content,
        strictness,
        context: {
          title: p.title,
          theme: p.theme,
          genre: p.mainGenre,
          targetAudience: p.targetReader,
          characters: p.characters.map(c => `${c.name}: ${c.role}`).join(', '),
        },
      }, settings);
      if (!result.score && !result.weaknesses.length && !result.strengths.length) {
        readFailed('AIの返事から講評を読み取れませんでした。保存はしていません。もう一度試してください。');
        return;
      }
      const saved: SavedEvaluation = { ...result, id: generateUUID(), date: new Date(), mode, targetType: t.type, targetTitle: t.title };
      await updateProject(latest => ({ evaluations: [...(latest.evaluations ?? []), saved] }), true, p.id);
      setLastEvaluation(p.id, saved.id);
      showSuccess('講評が届きました。診断書の「講評」にも入れました');
    } catch (error) {
      showError(error instanceof Error ? `講評を受けられませんでした：${error.message}` : '講評を受けられませんでした');
    } finally {
      completeTask(id);
    }
  }, [currentProject, isConfigured, settings, isKeyActive, startTask, completeTask, updateProject, showError, showSuccess, readFailed]);

  const busy = !!pid && isKeyActive(evalTaskKey(pid));
  return { evaluate, busy };
}
