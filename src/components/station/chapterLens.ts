/**
 * 新UIの検査レンズ。章立て一覧の各章に、伏線・整合性・感情の情報を重ねて表示する。
 * 既存の解析結果（伏線トラッカー・整合性ガード・感情マップの保存データ）だけを読み、AIは呼ばない。
 */
import type { Project } from '../../types/project/project';

export type LensKey = 'foreshadowing' | 'consistency' | 'emotion';

export const LENS_LABELS: Record<LensKey, string> = {
  foreshadowing: '伏線',
  consistency: '整合性',
  emotion: '感情',
};

export type LensMarkKind = 'plant' | 'hint' | 'payoff' | 'plannedPayoff' | 'issue' | 'emotion';

export interface LensMark {
  kind: LensMarkKind;
  label: string;
  /** 感情の強さ（0-100）。emotion のときだけ */
  value?: number;
}

const POINT_LABEL = { plant: '設置', hint: 'ヒント', payoff: '回収' } as const;

/** 章ID → その章に重ねる印 */
export function chapterLensMarks(p: Project, lenses: ReadonlySet<LensKey>): Record<string, LensMark[]> {
  const marks: Record<string, LensMark[]> = {};
  const add = (chapterId: string, m: LensMark) => (marks[chapterId] ??= []).push(m);

  if (lenses.has('foreshadowing')) {
    for (const f of p.foreshadowings ?? []) {
      if (f.status === 'abandoned') continue;
      for (const pt of f.points) add(pt.chapterId, { kind: pt.type, label: `${POINT_LABEL[pt.type]}：${f.title}` });
      const paid = f.points.some(pt => pt.type === 'payoff');
      if (f.plannedPayoffChapterId && !paid) add(f.plannedPayoffChapterId, { kind: 'plannedPayoff', label: `回収予定：${f.title}` });
    }
  }

  if (lenses.has('consistency')) {
    const reports = p.consistencyReports ?? [];
    if (reports.length) {
      const latest = reports.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
      const counts = new Map<string, number>();
      for (const i of latest.issues) if (i.status === 'open') counts.set(i.chapterId, (counts.get(i.chapterId) ?? 0) + 1);
      for (const [chapterId, n] of counts) add(chapterId, { kind: 'issue', label: `矛盾の指摘 ${n}件` });
    }
  }

  if (lenses.has('emotion')) {
    for (const ce of p.emotionMap?.chapters ?? []) {
      const value = Math.max(0, Math.min(100, Math.round((ce.overallScore + 100) / 2)));
      add(ce.chapterId, { kind: 'emotion', label: `感情 ${ce.overallScore > 0 ? '+' : ''}${ce.overallScore}`, value });
    }
  }
  return marks;
}

/** 感情曲線用。章の並び順に overallScore（-100〜100）を返す。分析のない章は null */
export function emotionSeries(p: Project): (number | null)[] {
  const byId = new Map((p.emotionMap?.chapters ?? []).map(c => [c.chapterId, c.overallScore]));
  return p.chapters.map(c => byId.get(c.id) ?? null);
}
