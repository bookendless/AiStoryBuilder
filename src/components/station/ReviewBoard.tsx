/**
 * 新UIの分析の駅：診断書。
 * - 本文の計測（AIなし）・感情マップ・整合性の点検・伏線・AIの講評を、1枚の診断書にまとめる
 * - 所見は「要処置／経過観察／良好」。上に直す順番（処方箋）を並べ、所見から章や道具へ飛べる
 * - 「章ごとの表」で章を並べて比べ、「AIの講評」で前回の同じ見方と比べる
 * AIを呼ぶのは「講評してもらう」を押したときだけ（1回）。整合性の点検・感情マップは今までの道具を開く。
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Loader2, Sparkles } from 'lucide-react';
import type { Step } from '../../App';
import type { Project } from '../../types/project/project';
import type { EvaluationMode, EvaluationStrictness, SavedEvaluation } from '../../types/evaluation';
import { useProject } from '../../contexts/useProject';
import {
  EVAL_MODES,
  FindingWithDone,
  PARTS,
  SEV_STYLE,
  SEVERITY_LABEL,
  Severity,
  chapterName,
  compareWeaknesses,
  counts,
  emotionDate,
  emotionSeries,
  flatRuns,
  latestConsistency,
  median,
  modeLabel,
  prescription,
  previousOf,
  summaryLine,
} from './reviewModel';
import { useFindings, useReviewAI, useReviewOps, runFindingAction } from './useReview';
import { EVAL_TARGET_EVENT, REVIEW_VIEW_EVENT, useLastEvaluation } from './reviewStore';
import { CostTag, SevBadge } from './ReviewParts';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { clearStationSelection, requestCompanion, setStationSelection, useStationSelection } from './selection';

type View = 'chart' | 'table' | 'ai';
type Filter = Severity | 'done' | null;
const VIEW_KEY = 'review-view';
const STATION_COLOR = '#d9831f';
const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const chipOn = 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const toolBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60';

interface ReviewBoardProps {
  onNavigateToStep?: (step: Step) => void;
}

export const ReviewBoard: React.FC<ReviewBoardProps> = ({ onNavigateToStep }) => {
  const { currentProject } = useProject();
  const project = currentProject as Project;
  const { findings, metrics } = useFindings();
  const ops = useReviewOps();
  const sel = useStationSelection();
  const [view, setViewState] = useState<View>(() => {
    try { const v = localStorage.getItem(VIEW_KEY); return v === 'table' || v === 'ai' ? v : 'chart'; } catch { return 'chart'; }
  });
  const [filter, setFilter] = useState<Filter>(null);
  const setView = (v: View) => {
    setViewState(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 保存できなくても切り替える */ }
  };
  // 右パネル（章の「この章だけ講評」など）から表示を切り替える
  useEffect(() => {
    const on = (e: Event) => setView((e as CustomEvent<View>).detail);
    window.addEventListener(REVIEW_VIEW_EVENT, on);
    return () => window.removeEventListener(REVIEW_VIEW_EVENT, on);
  }, []);

  // Esc で選択を外す
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !(sel?.kind === 'finding' || sel?.kind === 'chapter')) return;
      if ((e.target as HTMLElement | null)?.closest('textarea,input,select,[role="dialog"]')) return;
      clearStationSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel]);

  const selectFinding = (id: string) => { setStationSelection({ kind: 'finding', id }); requestCompanion({ mode: 'sel' }); };
  const selectChapter = (id: string) => { setStationSelection({ kind: 'chapter', id }); requestCompanion({ mode: 'sel' }); };

  const c = counts(findings);
  const order = prescription(project, findings);
  const total = metrics.chapters.reduce((a, m) => a + m.totalChars, 0);
  const report = latestConsistency(project);
  const emoWhen = emotionDate(project);
  const fsCount = (project.foreshadowings ?? []).filter(f => f.status !== 'abandoned').length;
  const fmtDate = (d?: Date | string) => { if (!d) return ''; const t = new Date(d); return `${t.getMonth() + 1}/${t.getDate()}`; };

  // ---- 点検 ----
  type Check = GateCheck & { action?: { label: string; run: () => void } };
  const checks: Check[] = [
    c.fix ? { status: 'todo', text: `要処置が${c.fix}件残っている`, action: { label: '処方箋を見る', run: () => { setView('chart'); setFilter('fix'); } } } : { status: 'ok', text: '要処置は残っていない' },
    ...gateChecks('review', project).map(g => {
      if (g.status === 'ok') return g;
      if (g.tool) { const tool = g.tool; return { ...g, action: { label: '整合性チェックを開く', run: () => requestOpenTool(tool) } }; }
      return { ...g, action: { label: 'AIの講評へ', run: () => setView('ai') } };
    }),
  ];
  const openFs = (project.foreshadowings ?? []).filter(f => f.status === 'planted' || f.status === 'hinted').length;
  if (fsCount) checks.push(openFs ? { status: 'optional', text: `任意：未回収の伏線が${openFs}つ`, action: { label: '伏線を開く', run: () => requestOpenTool('foreshadowings') } } : { status: 'ok', text: '伏線はすべて回収済み' });
  if (!project.emotionMap?.chapters?.length && metrics.chapters.length >= 2) checks.push({ status: 'optional', text: '任意：感情マップで起伏を測る', action: { label: '感情マップを開く', run: () => requestOpenTool('emotionMap') } });
  const okN = checks.filter(x => x.status === 'ok').length;
  const needN = checks.filter(x => x.status !== 'optional').length;

  // ---- 所見のカード ----
  const card = (f: FindingWithDone) => {
    const on = sel?.kind === 'finding' && sel.id === f.id;
    return (
      <div
        key={f.id}
        data-finding={f.id}
        onClick={e => { if (!(e.target as HTMLElement).closest('button')) selectFinding(f.id); }}
        className={`rounded-xl border border-l-4 bg-white dark:bg-gray-800 p-2.5 space-y-1.5 cursor-pointer ${on ? 'border-ai-500 ring-2 ring-ai-500' : 'border-gray-200 dark:border-gray-700'} ${f.done ? 'opacity-60' : ''}`}
        style={{ borderLeftColor: SEV_STYLE[f.done ? 'done' : f.sev].bar }}
      >
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <SevBadge f={f} />
          <b className="flex-1 min-w-[12rem] text-sm text-gray-900 dark:text-white">{f.title}</b>
          <span className="text-[11px] text-gray-500">{f.source}<CostTag ai={f.ai} /></span>
        </div>
        {f.body && <p className="text-[13px] text-gray-700 dark:text-gray-300">{f.body}</p>}
        {f.quote && <blockquote className="border-l-2 border-gray-300 dark:border-gray-600 pl-2 font-['Noto_Serif_JP'] text-[13px] text-gray-600 dark:text-gray-400">{f.quote}</blockquote>}
        {f.chapterIds.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {f.chapterIds.map(id => <button key={id} type="button" className={`${chip} ${chipOff} !py-0 text-[11px]`} onClick={() => selectChapter(id)}>{chapterName(project, id)}</button>)}
          </div>
        )}
        {f.sev !== 'good' && (
          <div className="flex flex-wrap items-center gap-1">
            {f.done ? (
              <>
                <span className="text-[11px] text-gray-500">次にAIで点検したときに確かめられます</span>
                <button type="button" className={smallBtn} onClick={() => ops.unmark(f)}>戻す</button>
              </>
            ) : (
              <>
                {f.actions.map((a, i) => <button key={i} type="button" className={smallBtn} onClick={() => runFindingAction(project.id, a)}>{a.label}</button>)}
                {f.doneBy !== 'none'
                  ? <button type="button" className={smallBtn} onClick={() => ops.markDone(f)}>直した</button>
                  : <span className="text-[11px] text-gray-500">本文を直すと、その場で測り直します</span>}
                {f.doneBy === 'consistency' && <button type="button" className={smallBtn} onClick={() => ops.ignore(f)}>見送る</button>}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const filtered = (f: FindingWithDone) => !filter || (filter === 'done' ? !!f.done : f.sev === filter && (f.sev === 'good' || !f.done));
  const sevRank = (f: FindingWithDone) => (f.done ? 3 : f.sev === 'fix' ? 0 : f.sev === 'watch' ? 1 : 2);

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg text-white" style={{ background: STATION_COLOR }}><Activity className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">分析</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">作品を診て、直す順番を決める</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          要処置 {c.fix}・経過観察 {c.watch}・点検 {okN}/{needN}
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full" style={{ width: `${needN ? (okN / needN) * 100 : 0}%`, background: STATION_COLOR }} />
          </span>
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => onNavigateToStep?.('draft')}>全{project.chapters.length}章・本文 {total.toLocaleString()}字</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('emotionMap')}>感情マップ {emoWhen || '未作成'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('consistencyGuard')}>整合性の点検 {report ? fmtDate(report.createdAt) : '未実施'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('foreshadowings')}>伏線 {fsCount}つ</button>
      </div>

      {/* 表示と道具 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden" role="tablist" aria-label="表示">
          {([['chart', '診断書'], ['table', '章ごとの表'], ['ai', 'AIの講評']] as [View, string][]).map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-3.5 py-1.5 text-sm ${view === v ? chipOn : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{l}</button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" className={toolBtn} onClick={() => requestOpenTool('consistencyGuard')} title="今までの整合性チェックを開きます。点検する章を選べます">整合性を点検<CostTag ai label="AI・章ごとに1回" /></button>
        <button type="button" className={toolBtn} onClick={() => requestOpenTool('emotionMap')}>感情マップ<CostTag ai /></button>
      </div>

      {view === 'chart' && (
        <>
          <section aria-label="診断書" className="rounded-xl border border-amber-200 dark:border-gray-700 bg-amber-50/40 dark:bg-gray-800 p-4 space-y-2.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-[11px] font-bold tracking-wider" style={{ color: STATION_COLOR }}>診断書</span>
              <b className="font-['Noto_Serif_JP'] text-lg text-gray-900 dark:text-white">{project.title || '無題'}</b>
              <span className="ml-auto text-xs text-gray-500">本文の計測はいま（AIなし）・全{project.chapters.length}章</span>
            </div>
            <p className="font-['Noto_Serif_JP'] text-[15px] leading-relaxed text-gray-800 dark:text-gray-100">{summaryLine(project, findings)}</p>
            <div className="flex flex-wrap gap-1.5">
              {([['fix', SEVERITY_LABEL.fix, c.fix], ['watch', SEVERITY_LABEL.watch, c.watch], ['good', SEVERITY_LABEL.good, c.good], ['done', '直した', c.done]] as [Exclude<Filter, null>, string, number][]).map(([k, l, n]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(f => (f === k ? null : k))} className={`${chip} ${filter === k ? chipOn : chipOff} inline-flex items-center gap-1.5`}>
                  <span className={`rounded px-1 text-[11px] font-bold ${SEV_STYLE[k].badge}`}>{l}</span>{n}
                </button>
              ))}
              {filter && <button type="button" className={`${chip} ${chipOff}`} onClick={() => setFilter(null)}>全部</button>}
            </div>
          </section>

          <section aria-label="処方箋" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-1.5">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">処方箋（直す順番）<span className="ml-2 text-xs font-normal text-gray-500">要処置から、章の順に</span></h2>
            {order.length ? (
              <ol className="list-decimal pl-5 space-y-1 text-[13px]">
                {order.map(f => (
                  <li key={f.id}>
                    <button type="button" className="text-left underline decoration-gray-300 hover:decoration-ai-500 text-gray-800 dark:text-gray-100" onClick={() => { setFilter(null); selectFinding(f.id); requestAnimationFrame(() => document.querySelector(`[data-finding="${CSS.escape(f.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); }}>{f.title}</button>
                    <span className="ml-1.5 align-middle"><SevBadge f={f} /></span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-gray-500">残っている処方はありません。</p>}
          </section>

          {PARTS.map(part => {
            const list = findings.filter(f => f.part === part.key && filtered(f)).sort((a, b) => sevRank(a) - sevRank(b));
            if (!list.length) return null;
            return (
              <section key={part.key} aria-label={part.label} className="space-y-1.5">
                <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400">{part.label}<span className="ml-2 text-[11px] font-normal">{part.desc}</span></h3>
                {list.map(card)}
              </section>
            );
          })}
          {!findings.length && <p className="text-sm text-gray-500">本文を書くか、感情マップ・整合性の点検・AIの講評を使うと、ここに所見が集まります。</p>}
        </>
      )}

      {view === 'table' && <ChapterTable project={project} findings={findings} metrics={metrics} onSelect={selectChapter} selectedId={sel?.kind === 'chapter' ? sel.id : null} />}

      {view === 'ai' && <EvaluationView project={project} />}

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-sky-400 bg-sky-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（書き出しへ進む前に）</h2>
        <ul className="space-y-1">
          {checks.map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className={`w-4 text-center ${x.status === 'ok' ? 'text-emerald-600' : x.status === 'optional' ? 'text-gray-400' : 'text-red-600'}`} aria-hidden="true">
                {x.status === 'ok' ? '✓' : x.status === 'optional' ? '・' : '✗'}
              </span>
              <span className="text-gray-800 dark:text-gray-200">{x.text}</span>
              {x.action && <button type="button" onClick={x.action.run} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700">{x.action.label}</button>}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <button type="button" onClick={() => onNavigateToStep?.('export')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">書き出しの駅へ →</button>
        </div>
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 章ごとの表と感情の起伏
// ---------------------------------------------------------------------------

const ChapterTable: React.FC<{
  project: Project;
  findings: FindingWithDone[];
  metrics: ReturnType<typeof useFindings>['metrics'];
  onSelect: (id: string) => void;
  selectedId: string | null;
}> = ({ project, findings, metrics, onSelect, selectedId }) => {
  const byId = new Map(metrics.chapters.map(m => [m.chapterId, m]));
  const series = emotionSeries(project);
  const hasEmo = series.some(s => s.score !== null);
  const midChars = median(metrics.chapters.map(m => m.totalChars));
  const maxChars = Math.max(1, ...metrics.chapters.map(m => m.totalChars));
  const avgSlop = metrics.averages.slopDensity;
  const avgRep = metrics.averages.repetitionRate ?? 0;
  const midCarry = median(metrics.chapters.map(m => m.carryOverRate).filter((v): v is number => v !== null));
  const tone = (v: number | null, base: number) => (v === null || !base ? '' : v >= base * 1.8 ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 font-bold' : v >= base * 1.3 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : '');
  const issues = (id: string) => findings.filter(f => f.id.startsWith('cons:') && !f.done && f.chapterIds.includes(id)).length;
  const fs = project.foreshadowings ?? [];
  const plants = (id: string) => fs.filter(f => f.points.some(pt => pt.type === 'plant' && pt.chapterId === id)).length;
  const due = (id: string) => fs.filter(f => (f.status === 'planted' || f.status === 'hinted') && f.plannedPayoffChapterId === id).length;

  // 感情の線
  const W = 640, H = 120;
  const n = project.chapters.length;
  const scores = series.map(s => s.score).filter((v): v is number => v !== null);
  const lo = Math.min(-10, ...scores), hi = Math.max(10, ...scores);
  const px = (i: number) => (n <= 1 ? W / 2 : 30 + (i * (W - 60)) / (n - 1));
  const py = (v: number) => H - 22 - ((v - lo) / (hi - lo || 1)) * (H - 38);
  const runs = flatRuns(series.map(s => s.score));
  let path = '';
  series.forEach((s, i) => { if (s.score !== null) path += `${path && series[i - 1]?.score !== null ? 'L' : 'M'}${px(i)},${py(s.score)} `; });

  return (
    <div className="space-y-2">
      <section aria-label="感情の起伏" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3">
        <div className="flex flex-wrap items-baseline gap-2 text-xs text-gray-500">
          <b className="text-sm text-gray-900 dark:text-white">感情の起伏</b>
          {hasEmo ? <span>感情マップ（{emotionDate(project)}）の総合スコア。網かけは起伏が平らな所</span> : <span>まだ感情マップがありません</span>}
          {!hasEmo && <button type="button" className={smallBtn} onClick={() => requestOpenTool('emotionMap')}>感情マップを開く<CostTag ai /></button>}
        </div>
        {hasEmo && (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto mt-1" role="img" aria-label="章ごとの感情の総合スコア">
            {runs.map(([a, b]) => <rect key={a} x={px(a) - 14} y={6} width={px(b) - px(a) + 28} height={H - 24} rx={6} fill="#d9831f" opacity={0.13} />)}
            <line x1={20} x2={W - 20} y1={py(0)} y2={py(0)} stroke="currentColor" className="text-gray-300 dark:text-gray-600" />
            <path d={path} fill="none" stroke="#d9831f" strokeWidth={2.5} />
            {series.map((s, i) => (
              <g key={s.chapterId} style={{ cursor: 'pointer' }} onClick={() => onSelect(s.chapterId)}>
                {s.score !== null && <circle cx={px(i)} cy={py(s.score)} r={selectedId === s.chapterId ? 7 : 5} fill="white" stroke="#d9831f" strokeWidth={2.5}><title>{`第${i + 1}章：${Math.round(s.score)}`}</title></circle>}
                <text x={px(i)} y={H - 4} textAnchor="middle" fontSize={11} className="fill-gray-500">{i + 1}</text>
              </g>
            ))}
          </svg>
        )}
      </section>
      <section aria-label="章ごとの表" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-x-auto">
        <table className="w-full min-w-[760px] text-xs">
          <thead>
            <tr className="text-left text-gray-500 border-b border-gray-200 dark:border-gray-700">
              {['章', '字数', '決まり文句（1000字あたり）', '章の中の反復', '前の章からの使い回し', '会話', '感情', '整合性', '伏線'].map(h => <th key={h} className="px-2 py-1.5 font-medium whitespace-nowrap">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {project.chapters.map((ch, i) => {
              const m = byId.get(ch.id);
              const s = series[i]?.score;
              const iss = issues(ch.id);
              const pl = plants(ch.id), du = due(ch.id);
              return (
                <tr key={ch.id} onClick={() => onSelect(ch.id)} className={`cursor-pointer border-b border-gray-100 dark:border-gray-700 ${selectedId === ch.id ? 'bg-ai-50 dark:bg-gray-700' : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}>
                  <td className="px-2 py-1.5 whitespace-nowrap text-gray-900 dark:text-gray-100"><button type="button" className="text-left" onClick={e => { e.stopPropagation(); onSelect(ch.id); }}>第{i + 1}章 {ch.title}</button></td>
                  {m ? (
                    <>
                      <td className="px-2 py-1.5 whitespace-nowrap"><span className="inline-block h-1.5 rounded align-middle mr-1.5" style={{ width: `${(m.totalChars / maxChars) * 70}px`, background: midChars && m.totalChars < midChars * 0.5 ? '#dc2626' : '#13a3a3' }} />{m.totalChars.toLocaleString()}</td>
                      <td className="px-2 py-1.5"><span className={`inline-block min-w-[3rem] text-center rounded px-1 ${tone(m.slopDensity, avgSlop)}`}>{m.slopDensity.toFixed(1)}</span></td>
                      <td className="px-2 py-1.5"><span className={`inline-block min-w-[3rem] text-center rounded px-1 ${tone(m.repetitionRate, avgRep)}`}>{m.repetitionRate === null ? '—' : `${Math.round(m.repetitionRate * 100)}%`}</span></td>
                      <td className="px-2 py-1.5"><span className={`inline-block min-w-[3rem] text-center rounded px-1 ${tone(m.carryOverRate, midCarry)}`}>{m.carryOverRate === null ? '—' : `${Math.round(m.carryOverRate * 100)}%`}</span></td>
                      <td className="px-2 py-1.5">{Math.round(m.dialogueRatio * 100)}%</td>
                    </>
                  ) : <td colSpan={5} className="px-2 py-1.5 text-gray-400">本文がまだありません</td>}
                  <td className="px-2 py-1.5">{s == null ? '—' : Math.round(s)}</td>
                  <td className="px-2 py-1.5">{iss ? <span className="rounded px-1 bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 font-bold">{iss}件</span> : '—'}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{pl ? `張る${pl}` : ''}{du ? <span className="ml-1 rounded px-1 bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 font-bold">回収予定${du}</span> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className="text-xs text-gray-500">色はこの作品の中での比べ方です（平均・真ん中の章より多いほど濃い）。決まり文句や反復に、良し悪しの決まった基準は置いていません。行を押すと、右にその章の所見が出ます。</p>
    </div>
  );
};

// ---------------------------------------------------------------------------
// AIの講評（前回の同じ見方と比べる）
// ---------------------------------------------------------------------------

const STRICT: { key: EvaluationStrictness; label: string }[] = [
  { key: 'gentle', label: 'やさしい' }, { key: 'normal', label: '普通' }, { key: 'strict', label: '厳しい' }, { key: 'harsh', label: '辛辣' },
];

const EvaluationView: React.FC<{ project: Project }> = ({ project }) => {
  const ai = useReviewAI();
  const lastId = useLastEvaluation(project.id);
  const [mode, setMode] = useState<EvaluationMode>('structure');
  const [strict, setStrict] = useState<EvaluationStrictness>('normal');
  const [target, setTarget] = useState<string>(() => {
    try { return sessionStorage.getItem(`review-target-${project.id}`) || 'all'; } catch { return 'all'; }
  });
  const [shownId, setShownId] = useState<string | null>(null);
  useEffect(() => { if (lastId) setShownId(lastId); }, [lastId]);
  useEffect(() => {
    const on = (e: Event) => setTarget((e as CustomEvent<string>).detail);
    window.addEventListener(EVAL_TARGET_EVENT, on);
    return () => window.removeEventListener(EVAL_TARGET_EVENT, on);
  }, []);

  const evals = useMemo(() => [...(project.evaluations ?? [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [project.evaluations]);
  const shown = evals.find(e => e.id === shownId);
  const prevSame = evals.find(e => e.mode === mode);
  const fmt = (d: Date | string) => { const t = new Date(d); return `${t.getMonth() + 1}/${t.getDate()}`; };

  const resultBox = (e: SavedEvaluation) => {
    const prev = previousOf(project, e);
    const cmp = prev ? compareWeaknesses(prev.weaknesses, e.weaknesses) : null;
    const quoteOf = (w: string) => e.weaknessDetails?.find(d => d.point === w || d.point.includes(w) || w.includes(d.point))?.quote;
    return (
      <section aria-label="講評の結果" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-['Noto_Serif_JP'] text-2xl font-bold text-gray-900 dark:text-white">{e.score}/5</span>
          {prev && <span className="text-sm text-gray-500">前回（{fmt(prev.date)}）{prev.score}/5</span>}
          <span className="text-xs text-gray-500">{modeLabel(e.mode)}・{e.targetTitle ?? ''}・{fmt(e.date)}</span>
        </div>
        {e.summary && <p className="text-sm text-gray-700 dark:text-gray-300">{e.summary}</p>}
        {cmp ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
            {([['消えた指摘（直せた所）', cmp.gone], ['残った指摘', cmp.kept], ['新しい指摘', cmp.added]] as [string, string[]][]).map(([h, list]) => (
              <div key={h} className="rounded-lg border border-gray-200 dark:border-gray-700 p-2 space-y-1">
                <b className="text-gray-800 dark:text-gray-100">{h}</b>
                {list.length ? <ul className="list-disc pl-4 space-y-1">{list.map(w => <li key={w}>{w}{quoteOf(w) && <span className="block text-gray-500">「{quoteOf(w)}」</span>}</li>)}</ul> : <p className="text-gray-400">なし</p>}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs space-y-1">
            <b className="text-gray-800 dark:text-gray-100">改善点</b>
            <ul className="list-disc pl-4 space-y-1">{e.weaknesses.map(w => <li key={w}>{w}{quoteOf(w) && <span className="block text-gray-500">「{quoteOf(w)}」</span>}</li>)}</ul>
            <p className="text-gray-500">この見方の講評は初めてです。次に講評を受けると、前回と比べて出します。</p>
          </div>
        )}
        {e.strengths.length > 0 && <p className="text-xs text-gray-600 dark:text-gray-400"><b>良い所：</b>{e.strengths.join('／')}</p>}
        {e.improvements.length > 0 && <p className="text-xs text-gray-600 dark:text-gray-400"><b>直し方：</b>{e.improvements.join('／')}</p>}
        <p className="text-[11px] text-gray-500">いちばん新しい講評の改善点は、診断書の「講評」に入ります。</p>
      </section>
    );
  };

  return (
    <div className="space-y-2">
      <section aria-label="AIの講評" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-16 text-gray-500">見方</span>
          {EVAL_MODES.map(m => <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)} className={`${chip} ${mode === m.key ? chipOn : chipOff}`}>{m.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-16 text-gray-500">厳しさ</span>
          {STRICT.map(s => <button key={s.key} type="button" aria-pressed={strict === s.key} onClick={() => setStrict(s.key)} className={`${chip} ${strict === s.key ? chipOn : chipOff}`}>{s.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-16 text-gray-500">読ませる所</span>
          <select aria-label="読ませる所" value={target} onChange={e => { setTarget(e.target.value); try { sessionStorage.setItem(`review-target-${project.id}`, e.target.value); } catch { /* なくてよい */ } }} className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm">
            <option value="all">作品全体（各章の本文。なければ概要）</option>
            <option value="synopsis">あらすじ</option>
            {project.chapters.map((c, i) => <option key={c.id} value={c.id}>第{i + 1}章 {c.title}</option>)}
          </select>
          <span className="flex-1" />
          <button type="button" disabled={ai.busy} onClick={() => void ai.evaluate(mode, strict, target)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60" title="押したときに1回だけAIを使います">
            {ai.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {ai.busy ? '読んでいます…' : 'AIに講評してもらう'}<span className="ml-1 rounded-full border border-white/50 px-1.5 text-[10px]">AI 1回</span>
          </button>
        </div>
        {prevSame && <p className="text-gray-500">前回のこの見方：{fmt(prevSame.date)}・{prevSame.score}/5（{prevSame.targetTitle ?? ''}）。講評が届いたら、前回と並べて比べます。</p>}
      </section>
      {shown && resultBox(shown)}
      {evals.length > 0 && (
        <section aria-label="これまでの講評" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-1">
          <b className="text-sm text-gray-900 dark:text-white">これまでの講評</b>
          {evals.map(e => (
            <button key={e.id} type="button" aria-pressed={shownId === e.id} onClick={() => setShownId(id => (id === e.id ? null : e.id))} className={`w-full flex gap-3 rounded-lg border px-2.5 py-1.5 text-xs text-left ${shownId === e.id ? 'border-ai-500 bg-ai-50 dark:bg-gray-700' : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
              <span className="w-10 text-gray-500">{fmt(e.date)}</span><span>{modeLabel(e.mode)}</span><span className="text-gray-500 truncate">{e.targetTitle ?? ''}</span><span className="ml-auto font-bold">{e.score}/5</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const ReviewStation: React.FC<ReviewBoardProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <ReviewBoard key={currentProject.id} {...props} /> : null;
};
