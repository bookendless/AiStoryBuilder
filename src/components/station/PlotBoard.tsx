/**
 * 新UIの構成の駅：ビート盤。
 * 構成の枠組みの段階を横に並べ、上に緊張の曲線を引く。段階の中身は盤の上でそのまま書く。
 * AIの案は段階の下に点線で出し、今の内容は書き換えない（採用したときだけ変わり、元に戻せる）。
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Layers, Loader2, Sparkles } from 'lucide-react';
import type { Project } from '../../types/project/project';
import type { Step } from '../../App';
import { useProject } from '../../contexts/useProject';
import { usePendingResult, PendingResult } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { STRUCTURE_LABELS, StageDef, StructureKey } from './chapterBoardModel';
import {
  STAGE_COLORS,
  STAGE_HINTS,
  STAGE_LIMIT,
  STRUCTURE_KEYS,
  TYPICAL_TENSION,
  hasContent,
  hasCustomTension,
  isFilled,
  mapStages,
  peakIndex,
  stageText,
  stagesOf,
  structureOf,
  tensionOf,
  tensionShifts,
} from './plotBoardModel';
import { usePlotBoardTemp, updatePlotBoardTemp } from './plotBoardStore';
import { usePlotBoardAI } from './usePlotBoardAI';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { requestCompanion, setStationSelection, useStationSelection } from './selection';

const ORDER_KEY = 'plot-board-order';
type Order = 'head' | 'tail';
const loadOrder = (): Order => {
  try { return localStorage.getItem(ORDER_KEY) === 'tail' ? 'tail' : 'head'; } catch { return 'head'; }
};

const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const priBtn = 'px-2 py-0.5 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-[11px]';
const GAP = 10; // 盤の列の間（gap-2.5）
const END_W = 150; // 右端の「結末」の列

// ---------------------------------------------------------------------------
// 段階の入力欄。打っている間は手元に持ち、少し止まったら・離れたら保存する
// ---------------------------------------------------------------------------

const StageTextarea: React.FC<{
  value: string;
  placeholder: string;
  label: string;
  onCommit: (v: string) => void;
  onFocus: () => void;
  onLocal: (v: string) => void;
}> = ({ value, placeholder, label, onCommit, onFocus, onLocal }) => {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  useEffect(() => {
    // 外で変わった（AIの案を採用した・元に戻した）ときは、書いている最中でなければ合わせる
    if (!focused.current) { setLocal(value); latest.current = value; }
  }, [value]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flush = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (latest.current !== value) onCommit(latest.current);
  };
  return (
    <textarea
      value={local}
      placeholder={placeholder}
      aria-label={`${label}の内容`}
      onFocus={() => { focused.current = true; onFocus(); }}
      onBlur={() => { focused.current = false; flush(); }}
      onChange={e => {
        const v = e.target.value;
        setLocal(v);
        latest.current = v;
        onLocal(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; onCommit(latest.current); }, 800);
      }}
      className="w-full min-h-[130px] resize-y rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1.5 text-[13px] leading-relaxed text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-ai-500"
    />
  );
};

// ---------------------------------------------------------------------------
// 緊張の曲線
// ---------------------------------------------------------------------------

const TensionCurve: React.FC<{
  stages: StageDef[];
  values: number[];
  typical: number[];
  custom: boolean;
  onChange: (v: number[]) => void;
}> = ({ stages, values, typical, custom, onChange }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [drag, setDrag] = useState<number[] | null>(null);
  const H = 120;
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const n = stages.length;
  const colW = (w - END_W - GAP * n) / n;
  const xs = stages.map((_, i) => i * (colW + GAP) + colW / 2);
  const y = (t: number) => H - 14 - (t / 100) * (H - 44);
  const toT = (py: number) => Math.max(0, Math.min(100, Math.round(((H - 14 - py) / (H - 44)) * 100)));
  const cur = drag ?? values;
  const smooth = (a: number[]) => {
    let d = `M${xs[0]} ${y(a[0])}`;
    for (let i = 1; i < a.length; i++) {
      const mx = (xs[i - 1] + xs[i]) / 2;
      d += ` C${mx} ${y(a[i - 1])} ${mx} ${y(a[i])} ${xs[i]} ${y(a[i])}`;
    }
    return d;
  };
  const peak = peakIndex(cur);

  const startDrag = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = wrap.current;
    if (!el) return;
    let next = [...cur];
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      next = [...next];
      next[i] = toT(ev.clientY - r.top);
      setDrag(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      setDrag(null);
      if (next[i] !== values[i]) onChange(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  return (
    <div ref={wrap} className="relative h-[120px]" style={{ gridColumn: '1 / -1' }}>
      {w > 0 && n > 0 && colW > 0 && (
        <svg width={w} height={H} className="absolute inset-0 overflow-visible" role="group" aria-label="緊張の曲線">
          {custom && <path d={smooth(typical)} fill="none" stroke="currentColor" className="text-gray-300 dark:text-gray-600" strokeWidth={2} strokeDasharray="5 5" />}
          <path d={`${smooth(cur)} L${xs[n - 1]} ${H} L${xs[0]} ${H}Z`} fill="#e0467c" fillOpacity={0.08} />
          <path d={smooth(cur)} fill="none" stroke="#e0467c" strokeWidth={3} strokeDasharray={custom || drag ? undefined : '7 5'} />
          {stages.map((st, i) => (
            <g
              key={st.key}
              tabIndex={0}
              role="slider"
              aria-label={`${st.label}の緊張`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={cur[i]}
              className="cursor-ns-resize focus:outline-none group"
              onPointerDown={startDrag(i)}
              onKeyDown={e => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                const next = [...values];
                next[i] = Math.max(0, Math.min(100, next[i] + (e.key === 'ArrowUp' ? 5 : -5)));
                onChange(next);
              }}
            >
              <circle cx={xs[i]} cy={y(cur[i])} r={16} fill="transparent" />
              <circle cx={xs[i]} cy={y(cur[i])} r={7} className="fill-white dark:fill-gray-800 group-focus-visible:stroke-[5]" stroke={STAGE_COLORS[i % STAGE_COLORS.length]} strokeWidth={3} />
              {i === peak && <text x={xs[i]} y={y(cur[i]) - 12} textAnchor="middle" className="fill-red-600 text-[10px] font-bold">山場</text>}
            </g>
          ))}
        </svg>
      )}
      <div className="absolute top-0 bottom-0 right-0 border-l border-dashed border-gray-300 dark:border-gray-600 grid place-items-center text-[11px] text-gray-500 text-center px-2" style={{ width: END_W }}>
        物語の種の結末<br />（曲線の外）
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 盤
// ---------------------------------------------------------------------------

export interface PlotBoardProps {
  onNavigateToStep?: (step: Step) => void;
}

export const PlotBoard: React.FC<PlotBoardProps> = ({ onNavigateToStep }) => {
  const { currentProject, updateProject } = useProject();
  const { pendingResults, openResult, discardResult, removeResult } = usePendingResult();
  const { showSuccess } = useToast();
  const ai = usePlotBoardAI();
  const temp = usePlotBoardTemp(currentProject?.id);
  const sel = useStationSelection();
  const [order, setOrderState] = useState<Order>(loadOrder);
  const [showSeed, setShowSeed] = useState(false);
  const [curveMoved, setCurveMoved] = useState(false);
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const [switchTo, setSwitchTo] = useState<StructureKey | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(true);

  const project = currentProject as Project;
  const s = structureOf(project);
  const stages = useMemo(() => stagesOf(s), [s]);
  const tension = tensionOf(project, s);
  const custom = hasCustomTension(project, s);
  const pid = project.id;

  useEffect(() => { setLengths({}); setCurveMoved(false); }, [s, pid]);

  const setOrder = (o: Order) => {
    setOrderState(o);
    try { localStorage.setItem(ORDER_KEY, o); } catch { /* 保存できなくても切り替える */ }
  };

  /** 段階の内容を変え、数秒だけ「元に戻す」を出す */
  const changePlot = useCallback((patch: Record<string, string | undefined>, message: string) => {
    const before: Record<string, unknown> = {};
    Object.keys(patch).forEach(k => { before[k] = (project.plot as unknown as Record<string, unknown>)[k]; });
    void updateProject(latest => ({ plot: { ...latest.plot, ...patch } as Project['plot'] }), true, pid);
    showSuccess(message, 7000, {
      action: { label: '元に戻す', onClick: () => void updateProject(latest => ({ plot: { ...latest.plot, ...before } as Project['plot'] }), true, pid) },
    });
  }, [project.plot, updateProject, showSuccess, pid]);

  const commitText = useCallback((key: string, v: string) => {
    void updateProject(latest => ({ plot: { ...latest.plot, [key]: v } }), false, pid);
  }, [updateProject, pid]);

  const saveTension = (v: number[]) => {
    void updateProject(latest => ({ plot: { ...latest.plot, tension: { ...(latest.plot.tension ?? {}), [s]: v } } }), false, pid);
    setCurveMoved(true);
  };
  const resetTension = () => {
    const before = project.plot.tension?.[s];
    void updateProject(latest => {
      const t = { ...(latest.plot.tension ?? {}) };
      delete t[s];
      return { plot: { ...latest.plot, tension: t } };
    }, false, pid);
    setCurveMoved(false);
    showSuccess('起伏を型どおりに戻しました', 7000, {
      action: { label: '元に戻す', onClick: () => void updateProject(latest => ({ plot: { ...latest.plot, tension: { ...(latest.plot.tension ?? {}), [s]: before } } }), false, pid) },
    });
  };

  // ---- 枠組みの切り替え（ほかの枠組みの内容は消さない） ----
  const switchStructure = (to: StructureKey, message?: string) => {
    const from = s;
    setStationSelection(null);
    void updateProject(latest => ({ plot: { ...latest.plot, structure: to } }), true, pid);
    showSuccess(message ?? `「${STRUCTURE_LABELS[to]}」に切り替えました。${STRUCTURE_LABELS[from]}の内容は消えずに残っています`, 7000, {
      action: { label: '元に戻す', onClick: () => void updateProject(latest => ({ plot: { ...latest.plot, structure: from } }), true, pid) },
    });
  };
  const askSwitch = (to: StructureKey) => {
    if (to === s) return;
    if (hasContent(project, to) || !hasContent(project, s)) switchStructure(to);
    else setSwitchTo(to);
  };

  // ---- 届いた構成案と、比べている案 ----
  const plans = pendingResults.filter((r): r is PendingResult & { plotPlan: NonNullable<PendingResult['plotPlan']> } => !!r.plotPlan && r.projectId === pid);
  const comparing = plans.find(r => r.id === temp.compareId && r.plotPlan.structure === s) ?? null;
  const planLeft = comparing ? stages.filter(st => comparing.plotPlan.fields[st.key] && !temp.used.includes(st.key)) : [];
  const endCompare = () => updatePlotBoardTemp(pid, prev => ({ ...prev, compareId: null, used: [] }));
  const markUsed = (keys: string[]) => {
    if (!comparing) return;
    const used = [...temp.used, ...keys];
    if (stages.every(st => !comparing.plotPlan.fields[st.key] || used.includes(st.key))) {
      // 全部片付けたら比べ終え、受け取り箱からも静かに下ろす
      endCompare();
      removeResult(comparing.id);
    } else {
      updatePlotBoardTemp(pid, prev => ({ ...prev, used }));
    }
  };
  const startCompare = (r: (typeof plans)[number]) => {
    if (r.plotPlan.structure !== s) {
      setStationSelection(null);
      void updateProject(latest => ({ plot: { ...latest.plot, structure: r.plotPlan.structure as StructureKey } }), true, pid);
    }
    updatePlotBoardTemp(pid, prev => ({ ...prev, compareId: r.id, used: [] }));
  };
  const takeMany = (onlyEmpty: boolean) => {
    if (!comparing) return;
    const keys = planLeft.filter(st => !onlyEmpty || !isFilled(project, st.key)).map(st => st.key);
    if (!keys.length) return;
    const patch: Record<string, string> = {};
    keys.forEach(k => { patch[k] = comparing.plotPlan.fields[k]; });
    changePlot(patch, `${keys.length}段階に採用しました`);
    markUsed(keys);
  };

  // ---- 段階ごとの案 ----
  const takeProposal = (key: string, append: boolean) => {
    const p = temp.props[key];
    const label = stages.find(x => x.key === key)?.label ?? '';
    if (p) {
      const cur = stageText(project, key).trim();
      changePlot({ [key]: append && cur ? `${cur}\n${p.text}` : p.text }, `「${label}」に${append ? '足しました' : '採用しました'}`);
      updatePlotBoardTemp(pid, prev => { const props = { ...prev.props }; delete props[key]; return { ...prev, props }; });
    } else if (comparing?.plotPlan.fields[key]) {
      changePlot({ [key]: comparing.plotPlan.fields[key] }, `「${label}」に採用しました`);
      markUsed([key]);
    }
  };
  const dropProposal = (key: string) => {
    if (temp.props[key]) updatePlotBoardTemp(pid, prev => { const props = { ...prev.props }; delete props[key]; return { ...prev, props }; });
    else markUsed([key]);
  };

  const select = (key: string, open: boolean) => {
    const on = sel?.kind === 'stage' && sel.key === key;
    if (open && on) { setStationSelection(null); return; }
    setStationSelection({ kind: 'stage', key });
    if (open) requestCompanion({ mode: 'sel' });
  };

  const aiLabel = (i: number) => {
    const st = stages[i];
    const v = stageText(project, st.key).trim();
    if (v) return { label: 'AIで膨らませる', mode: 'expand' as const };
    if (i === stages.length - 1 && project.plot?.ending?.trim()) return { label: '結末から書く', mode: 'fromEnding' as const };
    if (order === 'tail' && i < stages.length - 1 && isFilled(project, stages[i + 1].key)) return { label: '次の段階から逆算', mode: 'backward' as const };
    return { label: 'AIに書いてもらう', mode: 'write' as const };
  };

  const issues = ai.issuesFor(project);
  const len = (key: string) => lengths[key] ?? stageText(project, key).length;

  // ---- 出口の点検 ----
  type Check = GateCheck & { action?: { label: string; run: () => void } };
  const checks: Check[] = gateChecks('plot2', project).map(c => {
    if (c.status === 'ok') return c;
    const empty = stages.find(st => !isFilled(project, st.key));
    if (/未入力/.test(c.text) && empty) {
      const i = stages.indexOf(empty);
      const a = aiLabel(i);
      return { ...c, text: `${c.text}（「${stages.filter(st => !isFilled(project, st.key)).map(st => st.label).join('」「')}」）`, action: { label: `「${empty.label}」を${a.label.replace(/^AIに|^AIで/, 'AIで')}`, run: () => void ai.proposeStage(empty.key, a.mode) } };
    }
    return c;
  });
  const over = stages.filter(st => len(st.key) > STAGE_LIMIT);
  if (over.length) checks.push({ status: 'todo', text: `「${over.map(x => x.label).join('」「')}」が${STAGE_LIMIT}字を超えている`, action: { label: '短くする案', run: () => void ai.proposeStage(over[0].key, 'shorten') } });
  const peak = peakIndex(tension);
  const late = peak >= Math.floor(stages.length / 2);
  checks.push(late
    ? { status: 'ok', text: `山場は「${stages[peak]?.label}」（後半）にある` }
    : { status: 'optional', text: `任意：山場が「${stages[peak]?.label}」で、前半に寄っている（緊張の曲線で見直せます）` });
  if (!issues) checks.push({ status: 'optional', text: '任意：一貫性を確かめる', action: { label: '一貫性を確かめる', run: () => void ai.check() } });
  else checks.push(issues.length ? { status: 'optional', text: `一貫性の指摘が${issues.length}件ある（直さなくても進めます）` } : { status: 'ok', text: '一貫性を確かめた' });

  const filledN = stages.filter(st => isFilled(project, st.key)).length;
  const ending = project.plot?.ending?.trim();
  const busyPlan = ai.isPlanBusy;

  const sl = (v: string | undefined, ph: string) => (v?.trim()
    ? <span className="border-b-2 border-violet-500 px-0.5">{v.trim()}</span>
    : <span className="border-b-2 border-dashed border-gray-400 text-gray-400 px-0.5">{ph}</span>);

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-500 text-white"><Layers className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">構成</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">物語の骨組みを段階ごとに決める</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {filledN}/{stages.length}段階
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full bg-indigo-500" style={{ width: `${stages.length ? (filledN / stages.length) * 100 : 0}%` }} />
          </span>
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" aria-pressed={showSeed} className={`${chip} ${showSeed ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900' : chipOff}`} onClick={() => setShowSeed(v => !v)}>物語の種（一文）</button>
        <button
          type="button"
          className={`${chip} ${chipOff} max-w-[22rem] truncate`}
          title={ending ? '結末から逆算する書き方にします' : '物語の種の駅で結末を決められます'}
          onClick={() => (ending ? setOrder('tail') : onNavigateToStep?.('plot1'))}
        >
          結末：{ending || '未設定'}
        </button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('characters')}>人物 {project.characters.length}人</button>
        {showSeed && (
          <p className="basis-full rounded-lg bg-gray-50 dark:bg-gray-900/40 px-3 py-2 text-sm leading-loose text-gray-800 dark:text-gray-200">
            {sl(project.plot?.setting, '舞台')}で、主人公が{sl(project.plot?.protagonistGoal, '目標')}とするが、{sl(project.plot?.mainObstacle, '障害')}が立ちはだかる。最後に{sl(project.plot?.ending, '結末')}。
            <span className="block text-xs text-gray-500">テーマ：{project.plot?.theme?.trim() || '未設定'}</span>
          </p>
        )}
      </div>

      {/* 枠組み */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="構成の枠組み">
        <span className="text-xs text-gray-500 dark:text-gray-400 mr-1">構成の枠組み</span>
        {STRUCTURE_KEYS.map(k => {
          const on = k === s;
          const has = hasContent(project, k);
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => askSwitch(k)} title={has ? '内容が入っています' : 'まだ空です'} className={`${chip} ${on ? 'bg-indigo-500 border-indigo-500 text-white' : chipOff}`}>
              {STRUCTURE_LABELS[k]}
              {has && <span className={`inline-block w-1.5 h-1.5 rounded-full ml-1.5 align-middle ${on ? 'bg-white' : 'bg-emerald-500'}`} aria-label="内容あり" />}
            </button>
          );
        })}
      </div>

      {/* 道具 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-gray-400">書く順</span>
        <span className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden" role="group" aria-label="書く順">
          {(['head', 'tail'] as const).map(o => (
            <button key={o} type="button" aria-pressed={order === o} onClick={() => setOrder(o)} className={`px-3 py-1 text-xs ${order === o ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}>
              {o === 'head' ? '始まりから' : '結末から逆算'}
            </button>
          ))}
        </span>
        <span className="flex-1" />
        <button type="button" disabled={busyPlan} onClick={() => void ai.proposePlan(order === 'tail')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60">
          {busyPlan ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busyPlan ? 'AIが構成を考えています…' : order === 'tail' && ending ? 'AIに結末から逆算した構成案をもらう' : 'AIに全段階の構成案をもらう'}
        </button>
        {(project.synopsis?.trim() || project.chapters.length > 0) && (
          <button type="button" disabled={ai.isInferBusy} onClick={() => void ai.infer()} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm disabled:opacity-60">
            {ai.isInferBusy ? '推定しています…' : 'あらすじと章から推定'}
          </button>
        )}
        <button type="button" disabled={ai.isCheckBusy} onClick={() => { setIssuesOpen(true); void ai.check(); }} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm disabled:opacity-60">
          {ai.isCheckBusy ? '確かめています…' : '一貫性を確かめる'}
        </button>
      </div>

      {/* 届いた構成案 */}
      {!comparing && plans.map(r => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300 break-all">{r.label}が届いています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">
            今の内容は書き換えません。盤の上で段階ごとに比べて採用できます。{r.plotPlan.structure !== s ? '比べると枠組みが切り替わります。' : ''}
          </span>
          <span className="flex-1" />
          <button type="button" onClick={() => startCompare(r)} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">盤の上で比べる</button>
          <button type="button" onClick={() => openResult(r.id)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs">一覧で見る</button>
          <button type="button" onClick={() => discardResult(r.id)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs">破棄</button>
        </div>
      ))}
      {comparing && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300">{comparing.label.replace(/：.*$/, '')}と比べています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">点線の枠が案です（残り{planLeft.length}段階）。採用しても「元に戻す」で戻せます。</span>
          <span className="flex-1" />
          <button type="button" disabled={!planLeft.some(st => !isFilled(project, st.key))} onClick={() => takeMany(true)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs disabled:opacity-40">空の段階だけ採用</button>
          <button type="button" disabled={!planLeft.length} onClick={() => takeMany(false)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs disabled:opacity-40">残りを全部採用</button>
          <button type="button" onClick={endCompare} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">比べ終える</button>
        </div>
      )}

      {/* 一貫性の指摘 */}
      {issues && issues.length > 0 && issuesOpen && (
        <section aria-label="一貫性の指摘" className="rounded-xl border border-amber-400 bg-amber-50/70 dark:bg-gray-800 px-3 py-2 text-sm space-y-1.5">
          <div className="flex items-center gap-2">
            <b className="text-amber-800 dark:text-amber-200">一貫性の指摘 {issues.length}件</b>
            <span className="flex-1" />
            <button type="button" onClick={() => setIssuesOpen(false)} className="px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs">畳む</button>
          </div>
          {issues.map((x, i) => {
            const st = x.key ? stages.find(y => y.key === x.key) : undefined;
            return (
              <div key={i} className="border-l-2 border-amber-500 pl-2 text-xs text-gray-700 dark:text-gray-300">
                {st && <b>{st.label}：</b>}{x.issue}
                {x.suggestion && <span className="block text-gray-500">提案：{x.suggestion}</span>}
                {st && (
                  <button type="button" disabled={ai.isStageBusy(st.key)} onClick={() => void ai.proposeStage(st.key, 'fix', { issue: x.issue, suggestion: x.suggestion })} className={`mt-1 ${smallBtn}`}>
                    この段階の直し案
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
      {issues && issues.length > 0 && !issuesOpen && (
        <button type="button" onClick={() => setIssuesOpen(true)} className="text-xs text-amber-700 dark:text-amber-300 underline">一貫性の指摘 {issues.length}件を開く</button>
      )}

      {/* 盤 */}
      <div className="overflow-x-auto pb-2" aria-label="ビート盤">
        <div
          className="grid gap-2.5 items-start"
          style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(170px, 1fr)) ${END_W}px`, minWidth: stages.length * 180 + END_W }}
        >
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 pt-1.5" style={{ gridColumn: '1 / -1' }}>
            <div className="flex flex-wrap items-center gap-2 px-3 text-[11px] text-gray-500" style={{ paddingRight: END_W + 8 }}>
              <b className="text-xs text-gray-800 dark:text-gray-100">緊張の曲線</b>
              <span>{custom ? 'あなたの起伏（点線は型どおり）' : '型どおりの起伏（点を上下に動かすと変えられます）'}</span>
              <span className="flex-1" />
              {curveMoved && tensionShifts(project, s).length > 0 && (
                <button type="button" onClick={() => { ai.fitTension(); setCurveMoved(false); }} className={priBtn}>この起伏に合わせた書き直し案をもらう</button>
              )}
              {custom && <button type="button" onClick={resetTension} className={smallBtn}>型どおりに戻す</button>}
            </div>
            <TensionCurve stages={stages} values={tension} typical={TYPICAL_TENSION[s]} custom={custom} onChange={saveTension} />
          </div>

          {stages.map((st, i) => {
            const color = STAGE_COLORS[i % STAGE_COLORS.length];
            const text = stageText(project, st.key);
            const on = sel?.kind === 'stage' && sel.key === st.key;
            const prop = temp.props[st.key] ?? (comparing && comparing.plotPlan.fields[st.key] && !temp.used.includes(st.key)
              ? { text: comparing.plotPlan.fields[st.key], note: comparing.label.replace(/：.*$/, ''), plan: true } : null);
            const busy = ai.isStageBusy(st.key);
            const chs = project.chapters.filter(c => c.stage === st.key).length;
            const nIssues = (issues ?? []).filter(x => x.key === st.key).length;
            const a = aiLabel(i);
            const ordNo = order === 'tail' ? stages.length - i : i + 1;
            const L = len(st.key);
            return (
              <section
                key={st.key}
                aria-label={st.label}
                className={`rounded-xl border p-2 flex flex-col gap-1.5 ${on ? 'ring-2 ring-ai-500' : ''}`}
                style={{ borderColor: `${color}66`, borderTop: `4px ${text.trim() ? 'solid' : 'dashed'} ${color}`, background: `${color}0d` }}
              >
                <button type="button" aria-pressed={on} onClick={() => select(st.key, true)} className="flex items-start gap-1.5 text-left">
                  <span
                    className="flex-none w-5 h-5 rounded-full grid place-items-center text-[11px] font-bold"
                    style={order === 'tail' ? { border: `1.5px solid ${color}`, color } : { background: color, color: '#fff' }}
                    title={order === 'tail' ? '逆算で書く順' : '書く順'}
                  >
                    {ordNo}
                  </span>
                  <span>
                    <b className="block text-[15px] leading-tight" style={{ color }}>{st.label}</b>
                    <span className="block text-[11px] text-gray-500">{STAGE_HINTS[st.key]?.desc}</span>
                  </span>
                </button>
                <StageTextarea
                  value={text}
                  label={st.label}
                  placeholder={STAGE_HINTS[st.key]?.ph ?? ''}
                  onCommit={v => commitText(st.key, v)}
                  onFocus={() => select(st.key, false)}
                  onLocal={v => setLengths(prev => ({ ...prev, [st.key]: v.length }))}
                />
                {busy && (
                  <p className="rounded-lg border-2 border-dashed border-ai-300 p-2 text-xs text-gray-600 dark:text-gray-300">
                    <Loader2 className="inline h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />AIが「{st.label}」を考えています…
                  </p>
                )}
                {prop && !busy && (
                  <div className="rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-800/60 p-2 space-y-1.5">
                    <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">{prop.note}</span>
                    <p className="text-xs leading-relaxed text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-all">{prop.text}</p>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => takeProposal(st.key, false)} className={priBtn}>{text.trim() ? 'これに置き換える' : '採用'}</button>
                      {text.trim() && !('plan' in prop) && <button type="button" onClick={() => takeProposal(st.key, true)} className={smallBtn}>後ろに足す</button>}
                      <button type="button" onClick={() => dropProposal(st.key)} className={smallBtn}>捨てる</button>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                  <span className={L > STAGE_LIMIT ? 'text-red-600 font-bold' : ''}>{L}/{STAGE_LIMIT}字</span>
                  {chs > 0 && <button type="button" onClick={() => onNavigateToStep?.('chapter')} title="章立ての駅でこの段階に置いた章" className="px-1.5 rounded-full border border-gray-300 dark:border-gray-600">章 {chs}</button>}
                  {nIssues > 0 && <button type="button" onClick={() => select(st.key, true)} className="px-1.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200">指摘 {nIssues}</button>}
                  <span className="flex-1" />
                  <button type="button" disabled={busy} onClick={() => void ai.proposeStage(st.key, a.mode)} className={smallBtn}>{a.label}</button>
                </div>
              </section>
            );
          })}

          <aside className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-2 text-xs space-y-1.5">
            <span className="block text-[11px] text-gray-500">物語の種で決めた結末</span>
            <p className="text-[13px] leading-relaxed text-gray-800 dark:text-gray-200">{ending || '（まだ決めていません）'}</p>
            <button type="button" onClick={() => onNavigateToStep?.('plot1')} className={smallBtn}>物語の種で直す</button>
          </aside>
        </div>
      </div>

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-indigo-400 bg-indigo-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（あらすじへ進む前に）</h2>
        <ul className="space-y-1">
          {checks.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className={`w-4 text-center ${c.status === 'ok' ? 'text-emerald-600' : c.status === 'optional' ? 'text-gray-400' : 'text-red-600'}`} aria-hidden="true">
                {c.status === 'ok' ? '✓' : c.status === 'optional' ? '・' : '✗'}
              </span>
              <span className="text-gray-800 dark:text-gray-200">{c.text}</span>
              {c.action && <button type="button" onClick={c.action.run} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700">{c.action.label}</button>}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <button type="button" onClick={() => onNavigateToStep?.('synopsis')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">あらすじの駅へ →</button>
        </div>
      </section>

      {/* 空の枠組みへ切り替えるとき */}
      {switchTo && (
        <SwitchDialog
          project={project}
          from={s}
          to={switchTo}
          onClose={() => setSwitchTo(null)}
          onBlank={() => { switchStructure(switchTo, `「${STRUCTURE_LABELS[switchTo]}」を空で始めます。${STRUCTURE_LABELS[s]}の内容は残っています`); setSwitchTo(null); }}
          onMigrate={() => {
            const snapshot = project;
            switchStructure(switchTo);
            void ai.migrate(snapshot, s, switchTo);
            setSwitchTo(null);
          }}
        />
      )}
    </div>
  );
};

const SwitchDialog: React.FC<{
  project: Project;
  from: StructureKey;
  to: StructureKey;
  onClose: () => void;
  onBlank: () => void;
  onMigrate: () => void;
}> = ({ project, from, to, onClose, onBlank, onMigrate }) => {
  const src = stagesOf(from);
  const dst = stagesOf(to);
  const map = mapStages(src, dst);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="plot-switch-title" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-gray-800 p-5 space-y-3 shadow-2xl font-['Noto_Sans_JP']">
        <h2 id="plot-switch-title" className="text-lg font-bold text-gray-900 dark:text-white">「{STRUCTURE_LABELS[to]}」はまだ空です</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300">「{STRUCTURE_LABELS[from]}」の内容は消えずに残ります（あとで戻せば元どおり）。新しい枠組みをどう始めるか選んでください。</p>
        <p className="text-xs text-gray-500">今の内容を移すと、こうなります：</p>
        <ol className="rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700 text-sm">
          {dst.map((d, i) => (
            <li key={d.key} className="grid grid-cols-[9em_1fr] gap-2 px-3 py-1.5">
              <b className="text-gray-900 dark:text-white">{d.label}</b>
              <span className="text-xs text-gray-500">
                ← {map[i].map(x => `${x.label}${isFilled(project, x.key) ? '' : '（空）'}`).join('・')}
                {map[i].every(x => !isFilled(project, x.key)) ? '。AIが前後から考えます' : ''}
              </span>
            </li>
          ))}
        </ol>
        <div className="grid gap-2">
          <button ref={first} type="button" onClick={onMigrate} className="text-left rounded-lg bg-ai-700 hover:bg-ai-800 text-white px-3 py-2">
            今の内容から移し替え案を作る
            <span className="block text-xs text-ai-100">AIが段階に合わせて書き直します。届いたら盤の上で比べてから採用します</span>
          </button>
          <button type="button" onClick={onBlank} className="text-left rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-gray-800 dark:text-gray-200">
            空のまま始める
            <span className="block text-xs text-gray-500">{STRUCTURE_LABELS[from]}の内容はそのまま残ります</span>
          </button>
          <button type="button" onClick={onClose} className="text-left rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-gray-800 dark:text-gray-200">やめる</button>
        </div>
      </div>
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const PlotStation: React.FC<PlotBoardProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <PlotBoard key={currentProject.id} {...props} /> : null;
};
