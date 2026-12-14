/**
 * 新UIの分析の駅：診断書のための純粋な関数。
 * 本文の計測（AIなし）・感情マップ・整合性の点検・伏線・保存済みの講評を、ひとつの「所見」の並びにまとめる。
 * どの所見にも、出どころと、AIの見立てかどうかを添える。新しくAIは呼ばない。
 */
import type { Project } from '../../types/project/project';
import type { Chapter } from '../../types/project/chapter';
import type { SavedEvaluation, EvaluationMode } from '../../types/evaluation';
import { CONSISTENCY_CATEGORY_LABELS, type ConsistencyIssue } from '../../types/consistency';
import { HIGHLIGHT_RATIO, type ProjectQualityMetrics } from '../../services/metrics/projectMetrics';
import type { ToolId } from './stationModel';

export type Severity = 'fix' | 'watch' | 'good';
export type Part = 'memory' | 'frame' | 'style' | 'critique';

export const SEVERITY_LABEL: Record<Severity, string> = { fix: '要処置', watch: '経過観察', good: '良好' };

/** 重さの札と左の線の色 */
export const SEV_STYLE: Record<Severity | 'done', { badge: string; bar: string }> = {
  fix: { badge: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300', bar: '#dc2626' },
  watch: { badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300', bar: '#d97706' },
  good: { badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300', bar: '#059669' },
  done: { badge: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300', bar: '#9ca3af' },
};

export const PARTS: readonly { key: Part; label: string; desc: string }[] = [
  { key: 'memory', label: '記憶', desc: '整合性・伏線' },
  { key: 'frame', label: '骨格', desc: '章の長さ・起伏' },
  { key: 'style', label: '体質', desc: '文章の癖（AIなしで測る）' },
  { key: 'critique', label: '講評', desc: 'AIの講評' },
];

export const EVAL_MODES: readonly { key: EvaluationMode; label: string }[] = [
  { key: 'structure', label: '構造・プロット' },
  { key: 'character', label: 'キャラクター' },
  { key: 'style', label: '文体・表現' },
  { key: 'persona', label: '読者ペルソナ' },
];
export const modeLabel = (m: EvaluationMode) => EVAL_MODES.find(x => x.key === m)?.label ?? m;

/** 所見から開ける所 */
export type FindingAction =
  | { kind: 'draft'; chapterId: string; label: string }
  | { kind: 'tool'; tool: ToolId; label: string }
  | { kind: 'step'; step: 'plot2' | 'chapter' | 'character'; label: string };

export interface Finding {
  /** 出どころのIDから作る（作り直しても同じになる） */
  id: string;
  part: Part;
  sev: Severity;
  title: string;
  body: string;
  quote?: string;
  chapterIds: string[];
  /** 出どころ（例：「整合性の点検（12/12）」） */
  source: string;
  /** AIの見立てか（false は本文や記録から測ったもの） */
  ai: boolean;
  actions: FindingAction[];
  /** 「直した」の付け方。consistency は指摘を解決済みに、mark は印を残す、none は本文を直せば自然に消える */
  doneBy: 'consistency' | 'mark' | 'none';
  /** consistency のときの指摘ID */
  issueId?: string;
}

const md = (d: Date | string | undefined) => {
  if (!d) return '';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : `${t.getMonth() + 1}/${t.getDate()}`;
};

export function median(values: number[]): number {
  const s = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const chapterNo = (p: Project, id: string) => p.chapters.findIndex(c => c.id === id) + 1;
export const chapterName = (p: Project, id: string) => {
  const i = p.chapters.findIndex(c => c.id === id);
  return i < 0 ? '（消えた章）' : `第${i + 1}章`;
};
const hasBody = (c: Chapter) => !!(c.draft ?? '').trim();

/** 最新の整合性レポートの、まだ開いている指摘 */
export function latestConsistency(p: Project) {
  const reports = p.consistencyReports ?? [];
  if (!reports.length) return null;
  return reports.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
}

/** 見方ごとの、いちばん新しい講評 */
export function latestEvaluations(p: Project): SavedEvaluation[] {
  const by = new Map<EvaluationMode, SavedEvaluation>();
  for (const e of p.evaluations ?? []) {
    const cur = by.get(e.mode);
    if (!cur || new Date(e.date) > new Date(cur.date)) by.set(e.mode, e);
  }
  return [...by.values()];
}

/** 文の中の「第N章」や章の題から、関わる章を拾う */
export function chaptersMentioned(p: Project, text: string): string[] {
  const ids = new Set<string>();
  for (const m of text.matchAll(/第\s*([0-9０-９]+)\s*(?:[〜~～・、]\s*([0-9０-９]+)\s*)?章/g)) {
    const toN = (s: string) => Number(s.replace(/[０-９]/g, d => String('０１２３４５６７８９'.indexOf(d))));
    const a = toN(m[1]);
    const b = m[2] ? toN(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b) && n - Math.min(a, b) < 20; n++) {
      const c = p.chapters[n - 1];
      if (c) ids.add(c.id);
    }
  }
  for (const c of p.chapters) if (c.title && c.title.length >= 3 && text.includes(c.title)) ids.add(c.id);
  return [...ids];
}

/** 感情マップの線（作品の章の順。マップにない章は null） */
export function emotionSeries(p: Project): { chapterId: string; score: number | null; pace: number | null }[] {
  const map = new Map((p.emotionMap?.chapters ?? []).map(c => [c.chapterId, c]));
  return p.chapters.map(c => {
    const e = map.get(c.id);
    return { chapterId: c.id, score: e ? e.overallScore : null, pace: e ? e.pace : null };
  });
}

/** 起伏が平らに続く所（3章以上、幅 flat 以下）。最初と最後の章の番号（0始まり） */
export function flatRuns(values: (number | null)[], flat = 10, min = 3): [number, number][] {
  const runs: [number, number][] = [];
  let start = 0;
  const close = (end: number) => { if (end - start + 1 >= min) runs.push([start, end]); };
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) { close(i - 1); start = i + 1; continue; }
    const seg = values.slice(start, i + 1) as number[];
    if (Math.max(...seg) - Math.min(...seg) > flat) {
      close(i - 1);
      // 平らさを保てる所まで始まりを詰める
      start = i;
      while (start > 0 && values[start - 1] !== null) {
        const s2 = values.slice(start - 1, i + 1) as number[];
        if (Math.max(...s2) - Math.min(...s2) > flat) break;
        start--;
      }
    }
  }
  close(values.length - 1);
  return runs;
}

export function emotionDate(p: Project): string {
  const ds = (p.emotionMap?.chapters ?? []).map(c => new Date(c.analyzedAt).getTime()).filter(Number.isFinite);
  return ds.length ? md(new Date(Math.max(...ds))) : '';
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * 所見をそろえる。marks は「直した」の印（所見ID → 付けた日時）。
 */
export function buildFindings(p: Project, metrics: ProjectQualityMetrics, marks: Record<string, string> = {}): FindingWithDone[] {
  const out: Finding[] = [];
  const draftOf = (id: string, label?: string): FindingAction => ({ kind: 'draft', chapterId: id, label: label ?? `${chapterName(p, id)}を執筆で開く` });

  // ---- 記憶：整合性 ----
  const report = latestConsistency(p);
  if (report) {
    const when = md(report.createdAt);
    for (const i of report.issues.filter((x: ConsistencyIssue) => x.status === 'open')) {
      out.push({
        id: `cons:${i.id}`, part: 'memory', sev: i.severity === 'high' ? 'fix' : 'watch',
        title: `${chapterName(p, i.chapterId)}：${CONSISTENCY_CATEGORY_LABELS[i.category] ?? '設定'}の食い違い`,
        body: i.description, quote: i.quote, chapterIds: [i.chapterId],
        source: `整合性の点検${when ? `（${when}）` : ''}`, ai: true,
        actions: [draftOf(i.chapterId), { kind: 'tool', tool: 'consistencyGuard', label: '整合性チェックを開く' }],
        doneBy: 'consistency', issueId: i.id,
      });
    }
  }

  // ---- 記憶：伏線 ----
  const fs = (p.foreshadowings ?? []).filter(f => f.status !== 'abandoned');
  const open = fs.filter(f => f.status === 'planted' || f.status === 'hinted');
  for (const f of open) {
    const plantAt = f.points.find(pt => pt.type === 'plant')?.chapterId;
    const plan = f.plannedPayoffChapterId;
    const planCh = plan ? p.chapters.find(c => c.id === plan) : undefined;
    const paid = !!plan && f.points.some(pt => pt.type === 'payoff' && pt.chapterId === plan);
    if (planCh && hasBody(planCh) && !paid) {
      out.push({
        id: `fs:${f.id}`, part: 'memory', sev: 'fix', title: `伏線「${f.title}」が回収されていない`,
        body: `${plantAt ? `${chapterName(p, plantAt)}で張られ、` : ''}${chapterName(p, plan!)}で回収する予定だが、その章を書いたのに回収の記録がない。`,
        chapterIds: [plantAt, plan!].filter((x): x is string => !!x), source: '伏線トラッカー', ai: false,
        actions: [{ kind: 'tool', tool: 'foreshadowings', label: '伏線を開く' }, draftOf(plan!)], doneBy: 'mark',
      });
    } else if (!plan && f.importance === 'high') {
      out.push({
        id: `fs:${f.id}`, part: 'memory', sev: 'watch', title: `伏線「${f.title}」に回収の予定がない`,
        body: '大事な伏線なのに、どの章で回収するかが決まっていない。',
        chapterIds: plantAt ? [plantAt] : [], source: '伏線トラッカー', ai: false,
        actions: [{ kind: 'tool', tool: 'foreshadowings', label: '伏線を開く' }, { kind: 'step', step: 'chapter', label: '章立てで回収の章を決める' }], doneBy: 'mark',
      });
    }
  }
  const resolved = fs.filter(f => f.status === 'resolved').length;
  if (resolved) {
    const done = resolved;
    out.push({
      id: 'fs:summary', part: 'memory', sev: 'good',
      title: done === fs.length ? `伏線${fs.length}つはすべて回収済み` : `伏線${fs.length}つのうち${done}つは回収済み`,
      body: open.length ? `残り：${open.slice(0, 4).map(f => `「${f.title}」`).join('')}${open.length > 4 ? ` ほか${open.length - 4}つ` : ''}` : '',
      chapterIds: [], source: '伏線トラッカー', ai: false,
      actions: [{ kind: 'tool', tool: 'foreshadowings', label: '伏線を開く' }], doneBy: 'none',
    });
  }

  // ---- 骨格：章の長さ ----
  const ms = metrics.chapters;
  if (ms.length >= 3) {
    const mid = median(ms.map(m => m.totalChars));
    const lastId = p.chapters[p.chapters.length - 1]?.id;
    for (const m of ms) {
      const r = mid ? m.totalChars / mid : 1;
      const isLast = m.chapterId === lastId;
      if (isLast && r < 0.5) {
        out.push({
          id: `len:${m.chapterId}`, part: 'frame', sev: 'fix', title: `結末の第${m.number}章が短い（${m.totalChars.toLocaleString()}字）`,
          body: `この作品の章の真ん中の長さ（${Math.round(mid).toLocaleString()}字）の${Math.round(r * 10)}割ほど。結末が急ぎ足になっていないか。`,
          chapterIds: [m.chapterId], source: '字数の計測', ai: false,
          actions: [draftOf(m.chapterId), { kind: 'step', step: 'chapter', label: '章立てで配分を見る' }], doneBy: 'none',
        });
      } else if (r < 0.4 || r > 2.5) {
        out.push({
          id: `len:${m.chapterId}`, part: 'frame', sev: 'watch', title: `第${m.number}章が${r < 1 ? '短い' : '長い'}（${m.totalChars.toLocaleString()}字）`,
          body: `この作品の章の真ん中の長さ（${Math.round(mid).toLocaleString()}字）の${r < 1 ? `${Math.round(r * 10)}割` : `${r.toFixed(1)}倍`}。${r < 1 ? '前後の章とまとめるか、場面を足すか。' : '分けると読みやすくならないか。'}`,
          chapterIds: [m.chapterId], source: '字数の計測', ai: false,
          actions: [draftOf(m.chapterId), { kind: 'step', step: 'chapter', label: '章立てで配分を見る' }], doneBy: 'none',
        });
      }
    }
  }

  // ---- 骨格：感情の起伏 ----
  const series = emotionSeries(p);
  if (series.some(s => s.score !== null)) {
    const when = emotionDate(p);
    const src = `感情マップ${when ? `（${when}）` : ''}`;
    for (const [a, b] of flatRuns(series.map(s => s.score))) {
      if (a === 0 && b === series.length - 1) continue; // 全部平らなら下で一つにまとめる
      const ids = series.slice(a, b + 1).map(s => s.chapterId);
      out.push({
        id: `flat:${series[a].chapterId}`, part: 'frame', sev: 'watch', title: `第${a + 1}〜${b + 1}章で起伏が平ら`,
        body: `感情の総合スコアが ${series.slice(a, b + 1).map(s => Math.round(s.score!)).join('・')} と続く。たるみになりやすい所。`,
        chapterIds: ids, source: src, ai: true, doneBy: 'mark',
        actions: [{ kind: 'step', step: 'plot2', label: '構成のビート盤で見る' }, draftOf(ids[Math.floor(ids.length / 2)])],
      });
    }
    const paces = series.map((s, i) => ({ i, v: s.pace })).filter((x): x is { i: number; v: number } => x.v !== null);
    if (paces.length >= 4) {
      const peak = paces.reduce((a, b) => (b.v > a.v ? b : a));
      const late = peak.i >= Math.floor(series.length / 2);
      out.push({
        id: 'peak', part: 'frame', sev: late ? 'good' : 'watch',
        title: late ? `山場は第${peak.i + 1}章で、後半に置けている` : `いちばん激しいのが第${peak.i + 1}章で、前半にある`,
        body: late ? `テンポ（激しさ）${Math.round(peak.v)}がいちばん高い。` : '後半にもっと強い山を置けないか。',
        chapterIds: [series[peak.i].chapterId], source: src, ai: true, doneBy: late ? 'none' : 'mark',
        actions: late ? [] : [{ kind: 'step', step: 'plot2', label: '構成のビート盤で見る' }],
      });
    }
  }

  // ---- 体質：文章の癖（AIなし） ----
  const styleStart = out.length;
  const avgSlop = metrics.averages.slopDensity;
  const avgRep = metrics.averages.repetitionRate;
  const carryMid = median(ms.map(m => m.carryOverRate).filter((v): v is number => v !== null));
  for (const m of ms) {
    if (avgSlop > 0 && m.slopDensity >= avgSlop * HIGHLIGHT_RATIO && m.slopDensity >= 1) {
      const top = [...m.slopHits].sort((a, b) => b.count - a.count).slice(0, 2);
      out.push({
        id: `slop:${m.chapterId}`, part: 'style', sev: 'watch', title: `第${m.number}章に決まり文句が多い`,
        body: `1000字あたり${m.slopDensity.toFixed(1)}回（この作品の平均は${avgSlop.toFixed(1)}回）。${top.map(h => `「${h.label}」${h.count}回`).join('、')}`,
        chapterIds: [m.chapterId], source: '定型表現の計測', ai: false, actions: [draftOf(m.chapterId)], doneBy: 'none',
      });
    }
    if (avgRep !== null && m.repetitionRate !== null && m.repetitionRate >= avgRep * HIGHLIGHT_RATIO && m.repetitionRate >= 0.05) {
      out.push({
        id: `rep:${m.chapterId}`, part: 'style', sev: 'watch', title: `第${m.number}章の中で、同じ言い回しが繰り返される`,
        body: `章の中の反復が${pct(m.repetitionRate)}（この作品の平均は${pct(avgRep)}）。`,
        chapterIds: [m.chapterId], source: '反復の計測', ai: false, actions: [draftOf(m.chapterId)], doneBy: 'none',
      });
    }
    if (m.carryOverRate !== null && m.carryOverRate >= Math.max(0.1, carryMid * 2)) {
      out.push({
        id: `carry:${m.chapterId}`, part: 'style', sev: 'watch', title: `第${m.number}章が、前の章の言い回しを使い回している`,
        body: `前の章と同じ言い回しが${pct(m.carryOverRate)}（この作品の真ん中は${pct(carryMid)}）。続けてAIで書いた章に出やすい。`,
        chapterIds: [m.chapterId], source: '反復の計測', ai: false, actions: [draftOf(m.chapterId)], doneBy: 'none',
      });
    }
  }
  if (ms.length >= 2 && out.length === styleStart) {
    out.push({
      id: 'style:ok', part: 'style', sev: 'good', title: '文章の癖に、章ごとの大きな偏りはない',
      body: '決まり文句・反復・使い回しが、どの章も作品の平均に近い。', chapterIds: [], source: '本文の計測', ai: false, actions: [], doneBy: 'none',
    });
  }

  // ---- 講評：見方ごとの最新の講評の、改善点 ----
  for (const e of latestEvaluations(p)) {
    const when = md(e.date);
    const quotes = e.weaknessDetails ?? [];
    e.weaknesses.forEach((w, i) => {
      const q = quotes.find(d => d.point === w || d.point.includes(w) || w.includes(d.point))?.quote;
      const ids = chaptersMentioned(p, `${w} ${q ?? ''}`);
      out.push({
        id: `eval:${e.id}:${i}`, part: 'critique', sev: 'watch', title: w,
        body: `AI講評（${modeLabel(e.mode)}${e.targetTitle ? `・${e.targetTitle}` : ''}）${e.score}/5 の改善点。`,
        quote: q, chapterIds: ids, source: `AI講評${when ? `（${when}）` : ''}`, ai: true,
        actions: ids.slice(0, 1).map(id => draftOf(id)), doneBy: 'mark',
      });
    });
  }

  // 「直した」の印を付けた所見は、経過観察・要処置から外す（印は消さずに残す）
  return out.map(f => (f.doneBy === 'mark' && marks[f.id] ? { ...f, done: true } : f));
}

export type FindingWithDone = Finding & { done?: boolean };

export const isOpen = (f: FindingWithDone) => f.sev !== 'good' && !f.done;

/** 直す順番：要処置から、章の順に */
export function prescription(p: Project, fs: FindingWithDone[]): FindingWithDone[] {
  const firstNo = (f: Finding) => (f.chapterIds.length ? Math.min(...f.chapterIds.map(id => chapterNo(p, id) || 999)) : 999);
  return fs.filter(isOpen).sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'fix' ? -1 : 1) || firstNo(a) - firstNo(b));
}

export function counts(fs: FindingWithDone[]) {
  return {
    fix: fs.filter(f => f.sev === 'fix' && !f.done).length,
    watch: fs.filter(f => f.sev === 'watch' && !f.done).length,
    good: fs.filter(f => f.sev === 'good').length,
    done: fs.filter(f => f.done).length,
  };
}

/** 診断書の一言（AIなしで組み立てる） */
export function summaryLine(p: Project, fs: FindingWithDone[]): string {
  const c = counts(fs);
  if (!fs.length) return 'まだ所見がありません。本文を書くか、感情マップ・整合性の点検・AIの講評を使うと、ここに集まります。';
  const head = c.fix ? `要処置が${c.fix}件、経過観察が${c.watch}件。` : c.watch ? `要処置はなく、経過観察が${c.watch}件。` : '要処置も経過観察もありません。';
  const order = prescription(p, fs);
  const first = order[0];
  if (!first) return head;
  if (!first.chapterIds.length) return `${head}いちばん先に見たいのは「${first.title}」。`;
  const id = [...first.chapterIds].sort((a, b) => chapterNo(p, a) - chapterNo(p, b))[0];
  const others = order.filter(f => f !== first && f.chapterIds.includes(id)).length;
  const what = first.title.includes(chapterName(p, id)) ? `「${first.title}」` : `${chapterName(p, id)}（${first.title}）`;
  return `${head}いちばん先に直したいのは${what}。${others ? `${chapterName(p, id)}には、ほかにも所見が${others}件重なっています。` : ''}`;
}

// ---------------------------------------------------------------------------
// 講評を前回と比べる
// ---------------------------------------------------------------------------

const bigrams = (s: string) => {
  const t = s.replace(/[\s、。「」『』（）()・,.!?！？]/g, '');
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
};

/** 二つの指摘が同じことを言っているか（文字の2つ組の重なり） */
export function samePoint(a: string, b: string, threshold = 0.45): boolean {
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  x.forEach(g => { if (y.has(g)) both++; });
  return (2 * both) / (x.size + y.size) >= threshold;
}

export function compareWeaknesses(prev: string[], next: string[]): { gone: string[]; kept: string[]; added: string[] } {
  const kept = next.filter(n => prev.some(p => samePoint(p, n)));
  const added = next.filter(n => !kept.includes(n));
  const gone = prev.filter(p => !next.some(n => samePoint(p, n)));
  return { gone, kept, added };
}

/** ある講評の、同じ見方の一つ前の講評 */
export function previousOf(p: Project, e: SavedEvaluation): SavedEvaluation | undefined {
  const t = new Date(e.date).getTime();
  return (p.evaluations ?? [])
    .filter(x => x.id !== e.id && x.mode === e.mode && new Date(x.date).getTime() < t)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
}

/** 講評に読ませる文章 */
export function evaluationTarget(p: Project, target: string): { content: string; type: SavedEvaluation['targetType']; title: string } {
  if (target === 'synopsis') return { content: p.synopsis ?? '', type: 'synopsis', title: 'あらすじ' };
  if (target === 'all') {
    const content = p.chapters
      .map((c, i) => {
        const body = (c.draft ?? '').trim() || (c.summary ?? '').trim();
        return body ? `# 第${i + 1}章 ${c.title}\n\n${body}` : '';
      })
      .filter(Boolean)
      .join('\n\n---\n\n');
    return { content, type: 'whole-story', title: '作品全体' };
  }
  const c = p.chapters.find(x => x.id === target);
  return { content: (c?.draft ?? '').trim() || (c?.summary ?? '').trim(), type: 'chapter', title: c ? `${chapterName(p, c.id)} ${c.title}` : '章' };
}
