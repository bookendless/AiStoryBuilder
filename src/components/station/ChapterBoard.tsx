import React, { useMemo, useState } from 'react';
import { List, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import type { Project } from '../../types/project/project';
import type { Chapter } from '../../types/project/chapter';
import type { Step } from '../../App';
import { usePendingResult, BoardPlanChapter } from '../../contexts/usePendingResult';
import { ChapterLensBar, LensMarks } from './ChapterLensBar';
import type { LensKey, LensMark } from './chapterLens';
import {
  BoardStage,
  STRUCTURE_LABELS,
  boardColumns,
  boardIssues,
  boardStages,
  NO_STAGE,
  castNames,
} from './chapterBoardModel';
import { useBoardTemp, updateBoardTemp } from './chapterBoardStore';
import { useChapterBoardAI } from './useChapterBoardAI';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { requestCompanion, setStationSelection, useStationSelection } from './selection';

/** 段階の色（列の枠と配分の帯）。段階の数は最大8 */
const STAGE_COLORS = ['#8b5cf6', '#5b6ee1', '#e0467c', '#2e9e5b', '#d9831f', '#2f8fd8', '#13a3a3', '#b4532a'];
const colorOf = (i: number) => STAGE_COLORS[i % STAGE_COLORS.length];

const VIEW_KEY = 'chapter-board-view';
type ViewOpt = { cast: boolean; words: boolean };
function loadView(): ViewOpt {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null') as Partial<ViewOpt> | null;
    if (v) return { cast: v.cast !== false, words: !!v.words };
  } catch { /* 既定値 */ }
  return { cast: true, words: false };
}

export interface ChapterBoardProps {
  project: Project;
  lenses: Set<LensKey>;
  onToggleLens: (k: LensKey) => void;
  lensMarks?: Record<string, LensMark[]>;
  staleIds: Set<string>;
  /** 古いあらすじの一括更新など、盤の上に出す帯 */
  banner?: React.ReactNode;
  onNavigateToStep?: (step: Step) => void;
  onMove: (id: string, stage: string, beforeId: string | null) => void;
  onAdd: (stage: string) => void;
  onTake: (g: BoardPlanChapter) => void;
  onTakeMany: (gs: BoardPlanChapter[]) => void;
  onGuessStages: () => void;
}

const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const smallBtn = 'px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';

export const ChapterBoard: React.FC<ChapterBoardProps> = ({
  project, lenses, onToggleLens, lensMarks, staleIds, banner, onNavigateToStep, onMove, onAdd, onTake, onTakeMany, onGuessStages,
}) => {
  const stages = useMemo(() => boardStages(project), [project]);
  const columns = useMemo(() => boardColumns(project), [project]);
  const issues = useMemo(() => boardIssues(project), [project]);
  const temp = useBoardTemp(project.id);
  const ai = useChapterBoardAI();
  const { pendingResults, openResult, discardResult } = usePendingResult();
  const sel = useStationSelection();
  const [view, setView] = useState<ViewOpt>(loadView);
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set());
  const [showSynopsis, setShowSynopsis] = useState(false);
  const [query, setQuery] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<string | null>(null);

  const no = (id: string) => project.chapters.findIndex(c => c.id === id) + 1;
  const toggleView = (k: keyof ViewOpt) => setView(v => {
    const next = { ...v, [k]: !v[k] };
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(next)); } catch { /* 保存できなくても切り替える */ }
    return next;
  });

  // 届いている章立て案と、比べている案
  const plans = pendingResults.filter(r => r.boardPlan && r.projectId === project.id);
  const comparing = plans.find(r => r.id === temp.compareId) ?? null;
  const titles = new Set(project.chapters.map(c => c.title));
  const planLeft = comparing
    ? comparing.boardPlan!.map((g, i) => ({ g, i })).filter(({ g, i }) => !temp.used.includes(i) && !titles.has(g.title))
    : [];
  const markUsed = (i: number) => {
    updateBoardTemp(project.id, prev => ({ ...prev, used: [...prev.used, i] }));
    if (comparing && planLeft.length <= 1) {
      // 最後の1枚を片付けたら比べ終える
      updateBoardTemp(project.id, prev => ({ ...prev, compareId: null, used: [] }));
      discardResult(comparing.id);
    }
  };
  const endCompare = () => updateBoardTemp(project.id, prev => ({ ...prev, compareId: null, used: [] }));

  const q = query.trim().toLowerCase();
  const matches = (c: Chapter) =>
    !q || [c.title, c.summary, c.setting, c.mood, ...(c.keyEvents ?? []), ...castNames(project, c.characters).map(n => n.name)]
      .some(v => (v ?? '').toLowerCase().includes(q));

  const total = project.chapters.length;
  const withSummary = project.chapters.filter(c => c.summary?.trim()).length;
  const structure = project.plot?.structure;

  const checks: (GateCheck & { action?: { label: string; run: () => void } })[] = gateChecks('chapter', project).map(c => {
    if (c.status === 'ok') return c;
    if (c.tool) return { ...c, action: { label: '開く', run: () => requestOpenTool(c.tool!) } };
    if (/概要が未入力/.test(c.text)) {
      const first = project.chapters.find(ch => !ch.summary?.trim());
      return first ? { ...c, action: { label: '概要を書く', run: () => { setStationSelection({ kind: 'chapter', id: first.id }); requestCompanion({ mode: 'sel' }); } } } : c;
    }
    if (/章がない段階/.test(c.text) && issues.emptyStages[0]) {
      const s = issues.emptyStages[0];
      return { ...c, action: { label: `「${s.label}」の章をAIに提案してもらう`, run: () => void ai.proposeForStage(s) } };
    }
    if (/段階が未定/.test(c.text)) return { ...c, action: { label: '並び順から仮に割り振る', run: onGuessStages } };
    return c;
  });

  const card = (c: Chapter, stageIndex: number) => {
    const on = sel?.kind === 'chapter' && sel.id === c.id;
    const marks = lensMarks?.[c.id];
    const words = (c.draft ?? '').replace(/\s/g, '').length;
    return (
      <button
        key={c.id}
        type="button"
        draggable
        onDragStart={e => { setDragId(c.id); e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragEnd={() => { setDragId(null); setDropStage(null); }}
        onDragOver={e => { if (dragId) { e.preventDefault(); e.stopPropagation(); } }}
        onDrop={e => {
          e.preventDefault(); e.stopPropagation();
          const id = e.dataTransfer.getData('text/plain') || dragId;
          setDropStage(null);
          setDragId(null);
          if (id && id !== c.id) onMove(id, stageIndex < 0 ? NO_STAGE : stages[stageIndex].key, c.id);
        }}
        onClick={() => { setStationSelection(on ? null : { kind: 'chapter', id: c.id }); if (!on) requestCompanion({ mode: 'sel' }); }}
        aria-pressed={on}
        data-chapter-card={c.id}
        className={`relative w-full text-left rounded-xl border bg-white dark:bg-gray-800 p-2.5 space-y-1 cursor-grab focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${on ? 'border-ai-500 ring-2 ring-ai-500' : 'border-gray-200 dark:border-gray-700 hover:border-gray-400'} ${dragId === c.id ? 'opacity-40' : ''} ${matches(c) ? '' : 'opacity-30'}`}
      >
        <span
          className={`absolute top-2.5 right-2.5 w-2 h-2 rounded-full ${c.draft?.trim() ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          title={c.draft?.trim() ? '草案あり' : '草案なし'}
        />
        <span className="flex items-baseline gap-1.5 pr-4">
          <span className="text-[11px] text-gray-500 flex-none">第{no(c.id)}章</span>
          <b className="text-sm text-gray-900 dark:text-white break-all">{c.title || '無題'}</b>
        </span>
        <span className={`block text-xs line-clamp-2 break-all ${c.summary?.trim() ? 'text-gray-600 dark:text-gray-400' : 'text-red-600 dark:text-red-400'}`}>
          {c.summary?.trim() || '概要が空です'}
        </span>
        {(view.cast || view.words || staleIds.has(c.id)) && (
          <span className="flex flex-wrap gap-1">
            {view.cast && castNames(project, c.characters).map(({ name, registered }) => (
              <span key={name} title={registered ? undefined : '人物一覧にいない端役'} className={`px-1.5 rounded text-[11px] ${registered ? 'bg-ai-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200' : 'bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200'}`}>{name}</span>
            ))}
            {view.words && <span className="px-1.5 rounded bg-gray-100 dark:bg-gray-700 text-[11px] text-gray-600 dark:text-gray-300">{words ? `${words.toLocaleString()}字` : '本文なし'}</span>}
            {staleIds.has(c.id) && <span className="px-1.5 rounded bg-amber-100 dark:bg-amber-900/40 text-[11px] text-amber-800 dark:text-amber-200">概要が本文より古い</span>}
          </span>
        )}
        {marks && marks.length > 0 && <span className="block"><LensMarks marks={marks} /></span>}
      </button>
    );
  };

  const ghost = (g: BoardPlanChapter, kind: 'stage' | 'plan', onTakeIt: () => void, onDrop: () => void, key: string) => (
    <div key={key} className="rounded-xl border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-800/60 p-2.5 space-y-1">
      <span className="text-[11px] font-bold text-ai-700 dark:text-ai-300">{kind === 'stage' ? 'AIの提案' : 'AIの案'}</span>
      <b className="block text-sm text-gray-900 dark:text-white break-all">{g.title}</b>
      {g.summary && <p className="text-xs text-gray-600 dark:text-gray-400 line-clamp-3 break-all">{g.summary}</p>}
      <div className="flex gap-1.5 pt-1">
        <button type="button" onClick={onTakeIt} className="px-2.5 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">盤に入れる</button>
        <button type="button" onClick={onDrop} className={smallBtn}>捨てる</button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-teal-600 text-white"><List className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">章立て</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">構成の段階に章を割り振る</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {total}章・概要あり {withSummary}/{total}
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full bg-teal-500" style={{ width: `${total ? (withSummary / total) * 100 : 0}%` }} />
          </span>
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => onNavigateToStep?.('plot2')} title="構成の駅で枠組みを変えられます">
          構成：{structure ? STRUCTURE_LABELS[structure] : '未選択'}
        </button>
        {stages.length > 0 && (
          <button
            type="button"
            aria-pressed={openNotes.size === stages.length}
            className={`${chip} ${openNotes.size === stages.length ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900' : chipOff}`}
            onClick={() => setOpenNotes(openNotes.size === stages.length ? new Set() : new Set(stages.map(s => s.key)))}
          >
            構成メモを全部ひらく
          </button>
        )}
        {project.synopsis?.trim() && (
          <button type="button" aria-pressed={showSynopsis} className={`${chip} ${showSynopsis ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900' : chipOff}`} onClick={() => setShowSynopsis(v => !v)}>
            あらすじ
          </button>
        )}
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('foreshadowings')}>伏線 {project.foreshadowings?.length ?? 0}件</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('characters')}>人物 {project.characters.length}人</button>
        {showSynopsis && (
          <p className="basis-full text-xs text-gray-600 dark:text-gray-300 whitespace-pre-wrap bg-gray-50 dark:bg-gray-900/40 rounded-lg p-2 max-h-40 overflow-y-auto">{project.synopsis}</p>
        )}
      </div>

      {banner}

      {/* 道具の列 */}
      <div className="flex flex-wrap items-center gap-2">
        <ChapterLensBar project={project} lenses={lenses} onToggle={onToggleLens} />
        <span className="text-xs text-gray-500 dark:text-gray-400 mt-3">カードに出す</span>
        <button type="button" aria-pressed={view.cast} onClick={() => toggleView('cast')} className={`mt-3 ${chip} ${view.cast ? 'bg-teal-600 border-teal-600 text-white' : chipOff}`}>登場人物</button>
        <button type="button" aria-pressed={view.words} onClick={() => toggleView('words')} className={`mt-3 ${chip} ${view.words ? 'bg-teal-600 border-teal-600 text-white' : chipOff}`}>文字数</button>
        <span className="relative mt-3">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="章を探す"
            aria-label="章を探す"
            className="w-36 pl-7 pr-6 py-1 rounded-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs text-gray-900 dark:text-white"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="検索を消す" className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400"><X className="h-3 w-3" /></button>
          )}
        </span>
        <button
          type="button"
          onClick={() => void ai.proposePlan()}
          disabled={ai.isPlanBusy}
          className="mt-3 ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60"
        >
          {ai.isPlanBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {ai.isPlanBusy ? 'AIが章立てを考えています…' : 'AIに章立てを提案してもらう'}
        </button>
      </div>

      {/* 配分 */}
      {stages.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span>配分</span>
          <span className="flex h-2.5 w-full max-w-md rounded-full overflow-hidden bg-gray-200 dark:bg-gray-700" role="img" aria-label="段階ごとの章の数">
            {stages.map((s, i) => {
              const n = columns[i]?.chapters.length ?? 0;
              const staged = total - issues.undecided.length;
              return n ? <span key={s.key} style={{ width: `${(n / Math.max(1, staged)) * 100}%`, background: colorOf(i) }} title={`${s.label} ${n}章`} /> : null;
            })}
          </span>
          <span>{stages.map((s, i) => `${s.label}${columns[i]?.chapters.length ?? 0}`).join('・')}</span>
          {issues.emptyStages.length > 0 && <span className="text-red-600 dark:text-red-400">「{issues.emptyStages.map(s => s.label).join('」「')}」が空です</span>}
        </div>
      )}
      {!structure && (
        <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          構成の駅で枠組み（起承転結・三幕構成など）を選ぶと、その段階ごとの列に章を並べられます。
          <button type="button" onClick={() => onNavigateToStep?.('plot2')} className="ml-2 font-bold underline">構成の駅へ</button>
        </p>
      )}

      {/* 届いた章立て案 */}
      {plans.length > 0 && !comparing && plans.map(r => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300">{r.label}が届いています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">今の章は書き換えません。盤の上で並べて、1枚ずつ取り込めます。</span>
          <span className="flex-1" />
          <button type="button" onClick={() => updateBoardTemp(project.id, prev => ({ ...prev, compareId: r.id, used: [] }))} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">盤の上で比べる</button>
          <button type="button" onClick={() => openResult(r.id)} className={smallBtn}>一覧で見る</button>
          <button type="button" onClick={() => discardResult(r.id)} className={smallBtn}>破棄</button>
        </div>
      ))}
      {comparing && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300">AIの章立て案と比べています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">点線のカードが案にだけある章です（残り{planLeft.length}枚。今と同じ題の章は出していません）。</span>
          <span className="flex-1" />
          <button
            type="button"
            disabled={!planLeft.length}
            onClick={() => { onTakeMany(planLeft.map(x => x.g)); updateBoardTemp(project.id, prev => ({ ...prev, compareId: null, used: [] })); discardResult(comparing.id); }}
            className={smallBtn}
          >
            残りを全部盤に入れる
          </button>
          <button type="button" onClick={endCompare} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">比べ終える</button>
        </div>
      )}

      {/* 盤 */}
      <div className="grid grid-flow-col auto-cols-[minmax(190px,1fr)] gap-2.5 overflow-x-auto pb-2 items-start" aria-label="章の絵コンテ">
        {columns.map(({ stage, chapters }) => {
          const si = stage ? stages.findIndex(s => s.key === stage.key) : -1;
          const key = stage?.key ?? NO_STAGE;
          const color = si >= 0 ? colorOf(si) : '#9ca3af';
          const ghosts = stage ? temp.ghosts[stage.key] ?? [] : [];
          const planHere = comparing ? planLeft.filter(({ g }) => (g.stage || NO_STAGE) === key) : [];
          const busy = stage ? ai.isStageBusy(stage.key) : false;
          const noteOpen = stage ? openNotes.has(stage.key) : false;
          return (
            <section
              key={key || 'none'}
              aria-label={stage?.label ?? '段階未定'}
              onDragOver={e => { if (dragId) { e.preventDefault(); setDropStage(key); } }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropStage(null); }}
              onDrop={e => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || dragId;
                setDropStage(null);
                setDragId(null);
                if (id) onMove(id, key, null);
              }}
              className={`rounded-xl border p-2 flex flex-col gap-2 min-h-[160px] ${stage ? '' : 'border-dashed'} ${dropStage === key ? 'outline-2 outline-dashed outline-offset-2' : ''}`}
              style={{ borderColor: `${color}66`, background: `${color}0f`, outlineColor: color }}
            >
              <div className="flex flex-wrap items-center gap-x-2">
                <b className="basis-full text-base" style={{ color }}>{stage?.label ?? (stages.length ? '段階未定' : '章')}</b>
                <span className="text-xs text-gray-500">{chapters.length}章</span>
                {stage && (
                  <button
                    type="button"
                    aria-expanded={noteOpen}
                    onClick={() => setOpenNotes(prev => { const n = new Set(prev); if (n.has(stage.key)) n.delete(stage.key); else n.add(stage.key); return n; })}
                    className="ml-auto text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
                  >
                    {noteOpen ? '構成メモを畳む' : '構成メモ'}
                  </button>
                )}
              </div>
              {stage && noteOpen && (
                <p className="text-xs text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 rounded-lg px-2 py-1.5 whitespace-pre-wrap">{stage.note || '構成の駅でこの段階はまだ空です'}</p>
              )}
              {!stage && stages.length > 0 && (
                <div className="text-xs text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 rounded-lg px-2 py-1.5 space-y-1.5">
                  <p>どの段階か決めると、配分の偏りが見えるようになります。カードを段階の列へドラッグするか、右の「選択中」で段階を選んでください。</p>
                  <button type="button" onClick={onGuessStages} className={smallBtn}>並び順から仮に割り振る</button>
                </div>
              )}
              {chapters.map(c => card(c, si))}
              {ghosts.map((g, i) => ghost(g, 'stage', () => {
                onTake(g);
                updateBoardTemp(project.id, prev => ({ ...prev, ghosts: { ...prev.ghosts, [stage!.key]: prev.ghosts[stage!.key].filter((_, j) => j !== i) } }));
              }, () => updateBoardTemp(project.id, prev => ({ ...prev, ghosts: { ...prev.ghosts, [stage!.key]: prev.ghosts[stage!.key].filter((_, j) => j !== i) } })), `g${i}`))}
              {planHere.map(({ g, i }) => ghost(g, 'plan', () => { onTake(g); markUsed(i); }, () => markUsed(i), `p${i}`))}
              {busy && (
                <p className="rounded-xl border-2 border-dashed border-ai-300 p-3 text-center text-xs text-gray-600 dark:text-gray-300">
                  <Loader2 className="inline h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />AIが「{stage!.label}」の章を考えています…
                </p>
              )}
              {stage && !chapters.length && !ghosts.length && !planHere.length && !busy && (
                <div className="rounded-xl border-2 border-dashed p-3 text-center text-xs text-gray-500 space-y-2" style={{ borderColor: `${color}88` }}>
                  <p>この段階にはまだ章がありません</p>
                  <button type="button" onClick={() => void ai.proposeForStage(stage)} className={smallBtn}>この段階の章をAIに提案してもらう</button>
                </div>
              )}
              {(stage || !stages.length) && (
                <div className="mt-auto flex gap-1.5">
                  <button type="button" onClick={() => onAdd(stage?.key ?? NO_STAGE)} className={`${smallBtn} flex-1 inline-flex items-center justify-center gap-1`}>
                    <Plus className="h-3 w-3" aria-hidden="true" />章を足す
                  </button>
                  {stage && chapters.length > 0 && (
                    <button type="button" disabled={busy} onClick={() => void ai.proposeForStage(stage as BoardStage)} className={`${smallBtn} flex-1`}>AIで1章足す</button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-teal-500 bg-teal-50/60 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（執筆へ進む前に）</h2>
        <ul className="space-y-1">
          {checks.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className={`w-4 text-center ${c.status === 'ok' ? 'text-emerald-600' : c.status === 'optional' ? 'text-gray-400' : 'text-red-600'}`} aria-hidden="true">
                {c.status === 'ok' ? '✓' : c.status === 'optional' ? '・' : '✗'}
              </span>
              <span className="text-gray-800 dark:text-gray-200">{c.text}</span>
              {c.action && <button type="button" onClick={c.action.run} className={smallBtn}>{c.action.label}</button>}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <button type="button" onClick={() => onNavigateToStep?.('draft')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">
            執筆の駅へ →
          </button>
        </div>
      </section>
    </div>
  );
};
