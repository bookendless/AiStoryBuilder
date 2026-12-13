/**
 * 新UIのあらすじの駅：段落レール。
 * 構成の段階ごとに1行ずつ並べ、その中にあらすじの段落を置く。右に構成メモを並べて、ずれが見えるようにする。
 * 保存はいつも project.synopsis の1つの文章（段落の間は空行）。段落と段階の対応は project.synopsisStages。
 * AIの案は段落の下に点線で出し、今の文章は書き換えない（採用したときだけ変わり、元に戻せる）。
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import type { Project } from '../../types/project/project';
import type { Foreshadowing } from '../../types/project/foreshadowing';
import type { Step } from '../../App';
import { useProject } from '../../contexts/useProject';
import { usePendingResult, PendingResult } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { generateUUID } from '../../utils/securityUtils';
import { STRUCTURE_LABELS } from './chapterBoardModel';
import { STAGE_COLORS, STAGE_HINTS, stageText, stagesOf, structureOf } from './plotBoardModel';
import {
  RailPara,
  TARGETS,
  WholeMode,
  emptyStages,
  isTentative,
  memoDrift,
  railLength,
  railOf,
  railPatch,
  sortByStage,
  splitBySentences,
  stageParas,
  undecided,
} from './synopsisRailModel';
import {
  dropParaProposals,
  newKey,
  paraKey,
  setSynopsisTarget,
  updateSynopsisRailTemp,
  useSynopsisRailTemp,
  useSynopsisTarget,
} from './synopsisRailStore';
import { applySynopsisPlan, useSynopsisRailAI } from './useSynopsisRailAI';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { requestCompanion, setStationSelection, useStationSelection } from './selection';

const MEMO_KEY = 'synopsis-memo-col';
const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const priBtn = 'px-2 py-0.5 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-[11px] disabled:opacity-50';
const toolBtn = 'px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60';

// ---------------------------------------------------------------------------
// 段落の入力欄。打っている間は手元に持ち、少し止まったら・離れたら保存する
// ---------------------------------------------------------------------------

const ParaTextarea: React.FC<{
  value: string;
  index: number;
  label: string;
  onCommit: (v: string) => void;
  onFocus: () => void;
  onLocal: (v: string) => void;
}> = ({ value, index, label, onCommit, onFocus, onLocal }) => {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const el = useRef<HTMLTextAreaElement>(null);
  // 中身に合わせて高さを伸び縮みさせる
  useLayoutEffect(() => {
    const t = el.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [local]);
  useEffect(() => {
    if (!focused.current) { setLocal(value); latest.current = value; }
  }, [value]);
  useEffect(() => () => {
    if (timer.current) { clearTimeout(timer.current); commitRef.current(latest.current); }
  }, []);
  const flush = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (latest.current !== value) onCommit(latest.current);
  };
  return (
    <textarea
      ref={el}
      data-para={index}
      value={local}
      rows={2}
      placeholder="ここにこの段階のあらすじを書く"
      aria-label={`${label}の段落`}
      onFocus={() => { focused.current = true; onFocus(); }}
      onBlur={() => { focused.current = false; flush(); }}
      onChange={e => {
        const v = e.target.value;
        setLocal(v);
        latest.current = v;
        onLocal(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; commitRef.current(latest.current); }, 800);
      }}
      className="w-full resize-none overflow-hidden bg-transparent px-1 py-0.5 font-['Noto_Serif_JP'] text-[15px] leading-[1.9] text-gray-900 dark:text-gray-100 focus:outline-none"
    />
  );
};

// ---------------------------------------------------------------------------
// レール
// ---------------------------------------------------------------------------

export interface SynopsisRailProps {
  onNavigateToStep?: (step: Step) => void;
}

type SynPlan = PendingResult & { synopsisPlan: NonNullable<PendingResult['synopsisPlan']> };

export const SynopsisRail: React.FC<SynopsisRailProps> = ({ onNavigateToStep }) => {
  const { currentProject, updateProject } = useProject();
  const { pendingResults, openResult, discardResult, removeResult } = usePendingResult();
  const { showSuccess } = useToast();
  const target = useSynopsisTarget();
  const ai = useSynopsisRailAI(target);
  const temp = useSynopsisRailTemp(currentProject?.id);
  const sel = useStationSelection();
  const [memoCol, setMemoColState] = useState(() => {
    try { return localStorage.getItem(MEMO_KEY) !== 'off'; } catch { return true; }
  });
  const [lengths, setLengths] = useState<Record<number, number>>({});
  const [menu, setMenu] = useState(false);
  const [reading, setReading] = useState(false);
  const [focusAt, setFocusAt] = useState<number | null>(null);

  const project = currentProject as Project;
  const pid = project.id;
  const s = structureOf(project);
  const stages = stagesOf(s);
  const rail = railOf(project);
  const hasMemo = stages.some(st => stageText(project, st.key).trim());
  const showMemo = memoCol && hasMemo;

  useEffect(() => { setLengths({}); }, [project.synopsis]);
  useEffect(() => {
    if (focusAt === null) return;
    const el = document.querySelector<HTMLTextAreaElement>(`textarea[data-para="${focusAt}"]`);
    if (el) { el.focus(); setFocusAt(null); }
  }, [focusAt, project.synopsisStages]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-syn-menu]')) setMenu(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);

  const setMemoCol = (v: boolean) => {
    setMemoColState(v);
    try { localStorage.setItem(MEMO_KEY, v ? 'on' : 'off'); } catch { /* 保存できなくても切り替える */ }
  };

  /** レールを変え、数秒だけ「元に戻す」を出す */
  const changeRail = useCallback((fn: (r: RailPara[], latest: Project) => RailPara[], message: string, reorder = true) => {
    const before = { synopsis: project.synopsis, synopsisStages: project.synopsisStages };
    if (reorder) dropParaProposals(pid);
    void updateProject(latest => railPatch(latest, fn(railOf(latest), latest)), true, pid);
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: () => void updateProject(before, true, pid) } });
  }, [project.synopsis, project.synopsisStages, updateProject, showSuccess, pid]);

  const commitPara = useCallback((index: number, v: string) => {
    void updateProject(latest => {
      const r = railOf(latest);
      if (!r[index]) return {};
      r[index] = { ...r[index], text: v };
      return railPatch(latest, r);
    }, false, pid);
  }, [updateProject, pid]);

  const moveTo = (index: number, stage: string | null) => {
    const label = stage ? stages.find(x => x.key === stage)?.label : '段階未定';
    changeRail(r => r.map((p, i) => (i === index ? { ...p, stage, tentative: false } : p)), `段落を「${label}」に移しました`);
    setStationSelection(null);
  };
  const addPara = (stage: string) => {
    const next = sortByStage([...rail, { text: '', stage, tentative: false }], stages);
    const at = next.map(p => p.stage).lastIndexOf(stage);
    dropParaProposals(pid);
    void updateProject(latest => railPatch(latest, sortByStage([...railOf(latest), { text: '', stage, tentative: false }], stages)), true, pid);
    setFocusAt(at);
  };
  const removePara = (index: number) => {
    changeRail(r => r.filter((_, i) => i !== index), '段落を消しました');
    setStationSelection(null);
  };
  const confirmAll = () => changeRail(r => r.map(p => ({ ...p, tentative: false })), '段階の割り振りを決めました', false);
  const splitSentences = () => {
    const next = splitBySentences(rail, stages);
    if (!next) return;
    changeRail(() => next, `文の切れ目で${next.length}つの段落に分けました（文章は変えていません）`);
  };

  // ---- 段落ごとの案 ----
  const takeProp = (key: string) => {
    const p = temp.props[key];
    if (!p) return;
    if (key.startsWith('p:')) {
      const i = Number(key.slice(2));
      changeRail(r => r.map((x, j) => (j === i ? { ...x, text: p.text } : x)), '段落を置き換えました', false);
    } else {
      const st = key.slice(4);
      changeRail(r => [...r, { text: p.text, stage: st, tentative: false }], `「${stages.find(x => x.key === st)?.label}」に段落を入れました`);
    }
    updateSynopsisRailTemp(pid, prev => { const props = { ...prev.props }; delete props[key]; return { ...prev, props }; });
  };
  const dropProp = (key: string) => updateSynopsisRailTemp(pid, prev => { const props = { ...prev.props }; delete props[key]; return { ...prev, props }; });

  // ---- 届いたあらすじ案と、比べている案 ----
  const plans = pendingResults.filter((r): r is SynPlan => !!r.synopsisPlan && r.projectId === pid);
  const comparing = plans.find(r => r.id === temp.compareId && r.synopsisPlan.structure === s) ?? null;
  const planLeft = comparing ? stages.filter(st => comparing.synopsisPlan.fields[st.key] && !temp.used.includes(st.key)) : [];
  const endCompare = () => updateSynopsisRailTemp(pid, prev => ({ ...prev, compareId: null, used: [] }));
  const markUsed = (keys: string[]) => {
    if (!comparing) return;
    const used = [...temp.used, ...keys];
    if (stages.every(st => !comparing.synopsisPlan.fields[st.key] || used.includes(st.key))) {
      endCompare();
      removeResult(comparing.id);
    } else {
      updateSynopsisRailTemp(pid, prev => ({ ...prev, used }));
    }
  };
  const takeStages = (keys: string[], message: string) => {
    if (!comparing || !keys.length) return;
    const fields = comparing.synopsisPlan.fields;
    const before = { synopsis: project.synopsis, synopsisStages: project.synopsisStages };
    dropParaProposals(pid);
    void updateProject(latest => applySynopsisPlan(latest, fields, keys), true, pid);
    showSuccess(message, 7000, { action: { label: '元に戻す', onClick: () => void updateProject(before, true, pid) } });
    markUsed(keys);
  };

  // ---- 伏線の候補 ----
  const fsAdded = (phrase: string) => (project.foreshadowings ?? []).some(f => f.title === phrase);
  const addForeshadow = (phrase: string, why: string) => {
    if (fsAdded(phrase)) { requestOpenTool('foreshadowings'); return; }
    const now = new Date();
    const f: Foreshadowing = {
      id: generateUUID(), title: phrase, description: why || 'あらすじから拾った伏線の候補', importance: 'medium', status: 'planted',
      category: 'plot', points: [], notes: 'あらすじの駅で拾った候補（回収はまだ未定）', createdAt: now, updatedAt: now,
    };
    void updateProject(latest => ({ foreshadowings: [...(latest.foreshadowings ?? []), f] }), true, pid);
    showSuccess(`「${phrase}」を伏線トラッカーに入れました`, 7000, {
      action: { label: '元に戻す', onClick: () => void updateProject(latest => ({ foreshadowings: (latest.foreshadowings ?? []).filter(x => x.id !== f.id) }), true, pid) },
    });
  };

  const selectPara = (i: number, open: boolean) => {
    setStationSelection({ kind: 'paragraph', index: i });
    if (open) requestCompanion({ mode: 'sel' });
  };

  // ---- 数え方・点検 ----
  const lenOf = (i: number) => lengths[i] ?? rail[i]?.text.trim().length ?? 0;
  const total = rail.reduce((a, _, i) => a + lenOf(i), 0);
  const empt = emptyStages(rail, stages);
  const undec = undecided(rail);
  const tentative = isTentative(rail);
  const filled = rail.filter(p => p.text.trim()).length;

  type Check = GateCheck & { action?: { label: string; run: () => void } };
  const checks: Check[] = gateChecks('synopsis', project).map(c => {
    if (c.status === 'ok') return c;
    if (/未入力/.test(c.text)) return { ...c, action: { label: '構成から全段落を書いてもらう', run: () => void ai.proposeWhole('fromPlot') } };
    if (c.tool) { const tool = c.tool; return { ...c, action: { label: '開く', run: () => requestOpenTool(tool) } }; }
    return c;
  });
  if (filled) {
    checks.splice(1, 0, empt.length
      ? { status: 'todo', text: `「${empt.map(x => x.label).join('」「')}」の段落がない`, action: { label: `「${empt[0].label}」を書いてもらう`, run: () => void ai.proposePara({ stage: empt[0].key }, 'write') } }
      : { status: 'ok', text: `${STRUCTURE_LABELS[s]}の${stages.length}段階すべてに段落がある` });
    if (tentative || undec.length) {
      checks.splice(2, 0, { status: 'optional', text: undec.length ? `任意：段階の決まっていない段落が${undec.length}つある` : '任意：段階の割り振りが仮のまま', action: tentative ? { label: 'この割り振りで決める', run: confirmAll } : undefined });
    }
    const lo = target * 0.6;
    const hi = target * 1.3;
    checks.push(total > hi
      ? { status: 'optional', text: `任意：目安${target}字に対して${total}字（長め）`, action: { label: '目安の字数に縮めた案', run: () => void ai.proposeWhole('summary') } }
      : total < lo
        ? { status: 'optional', text: `任意：目安${target}字に対して${total}字（短め）` }
        : { status: 'ok', text: `目安${target}字に近い（${total}字）` });
  }

  const ending = project.plot?.ending?.trim();
  const busyWhole = ai.isWholeBusy;
  const fsList = temp.fs ?? [];

  const paraBox = (p: RailPara, i: number) => {
    const key = paraKey(i);
    const prop = temp.props[key];
    const busy = ai.isParaBusy(key);
    const on = sel?.kind === 'paragraph' && sel.index === i;
    const fs = fsList.filter(x => p.text.includes(x.phrase));
    const v = p.text.trim();
    const label = p.stage ? stages.find(x => x.key === p.stage)?.label ?? '' : '段階未定';
    return (
      <div key={`${i}:${p.stage}`} className={`rounded-lg border bg-white dark:bg-gray-800 px-2 py-1.5 space-y-1 ${p.tentative && v ? 'border-dashed border-amber-500' : on ? 'border-ai-500 ring-1 ring-ai-500' : 'border-gray-200 dark:border-gray-700'}`}>
        <ParaTextarea value={p.text} index={i} label={label} onCommit={t => commitPara(i, t)} onFocus={() => selectPara(i, false)} onLocal={t => setLengths(prev => ({ ...prev, [i]: t.trim().length }))} />
        {fs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] text-gray-500">伏線の候補</span>
            {fs.map(x => {
              const added = fsAdded(x.phrase);
              return (
                <button
                  key={x.phrase}
                  type="button"
                  title={added ? '伏線トラッカーに入っています（押すと開きます）' : `${x.why}（押すと伏線トラッカーに入れます）`}
                  onClick={() => addForeshadow(x.phrase, x.why)}
                  className={`font-['Noto_Serif_JP'] px-1 underline underline-offset-4 ${added ? 'decoration-emerald-500 text-emerald-700 dark:text-emerald-300' : 'decoration-wavy decoration-amber-500 text-gray-800 dark:text-gray-200'}`}
                >
                  {x.phrase}{added ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
        )}
        {busy && <p className="rounded-lg border-2 border-dashed border-ai-300 p-2 text-xs text-gray-600 dark:text-gray-300"><Loader2 className="inline h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />AIが考えています…</p>}
        {prop && !busy && (
          <div className="rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-1.5">
            <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">AIの案（{prop.note}）</span>
            <p className="font-['Noto_Serif_JP'] text-sm leading-[1.9] text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{prop.text}</p>
            <div className="flex flex-wrap gap-1">
              <button type="button" onClick={() => takeProp(key)} className={priBtn}>{v ? 'これに置き換える' : '採用'}</button>
              <button type="button" onClick={() => dropProp(key)} className={smallBtn}>捨てる</button>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-gray-500">
          <span>{lenOf(i)}字</span>
          <select
            value={p.stage ?? ''}
            onChange={e => moveTo(i, e.target.value || null)}
            aria-label="この段落の段階"
            title="段階を選び直す"
            className={`rounded-md border bg-white dark:bg-gray-800 text-[11px] py-0.5 ${p.tentative && v ? 'border-amber-500' : 'border-gray-300 dark:border-gray-600'}`}
          >
            {stages.map(st => <option key={st.key} value={st.key}>{st.label}</option>)}
            <option value="">段階未定</option>
          </select>
          {p.tentative && v && <span className="text-amber-600">仮</span>}
          <span className="flex-1" />
          {v ? (
            <>
              <button type="button" disabled={busy} onClick={() => void ai.proposePara({ index: i }, 'fit')} className={smallBtn}>前後に合わせて書き直す</button>
              <button type="button" disabled={busy} onClick={() => void ai.proposePara({ index: i }, 'shorten')} className={smallBtn}>短く</button>
              <button type="button" disabled={busy} onClick={() => void ai.proposePara({ index: i }, 'lengthen')} className={smallBtn}>長く</button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy || !p.stage} onClick={() => void ai.proposePara({ index: i }, 'write')} className={smallBtn}>構成メモから書いてもらう</button>
              <button type="button" onClick={() => removePara(i)} className={smallBtn}>この段落を消す</button>
            </>
          )}
        </div>
      </div>
    );
  };

  const grid = showMemo ? 'md:grid-cols-[110px_minmax(0,1fr)_minmax(0,0.55fr)]' : 'md:grid-cols-[110px_minmax(0,1fr)]';

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-sky-600 text-white"><BookOpen className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">あらすじ</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">構成の段階ごとに、物語を段落で語る</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {total}字 / 目安
          <select value={target} onChange={e => setSynopsisTarget(Number(e.target.value))} aria-label="文字数の目安" className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs py-0.5">
            {TARGETS.map(t => <option key={t} value={t}>{t}字</option>)}
          </select>
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className={`block h-full ${total > target * 1.3 ? 'bg-red-500' : 'bg-sky-600'}`} style={{ width: `${Math.min(100, (total / target) * 100)}%` }} />
          </span>
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" className={`${chip} ${chipOff}`} title="段落レールの段階は構成の駅の枠組みに従います" onClick={() => onNavigateToStep?.('plot2')}>
          構成：{STRUCTURE_LABELS[s]}（{stages.length}段階）{project.plot?.structure ? '' : '・未選択'}
        </button>
        {hasMemo && (
          <button type="button" aria-pressed={memoCol} onClick={() => setMemoCol(!memoCol)} className={`${chip} ${memoCol ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900' : chipOff}`}>構成メモを横に出す</button>
        )}
        <button type="button" className={`${chip} ${chipOff} max-w-[22rem] truncate`} onClick={() => onNavigateToStep?.('plot1')}>結末：{ending || '未設定'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('characters')}>人物 {project.characters.length}人</button>
        {project.chapters.length > 0 && <button type="button" className={`${chip} ${chipOff}`} onClick={() => onNavigateToStep?.('chapter')}>章 {project.chapters.length}</button>}
        {!hasMemo && <span className="basis-full text-xs text-gray-500">構成がまだ空なので、構成メモの列は出ません。構成の駅の「あらすじと章から推定」で、このあらすじから構成を起こせます。</span>}
      </div>

      {/* 仮の割り振り */}
      {(tentative || undec.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500 bg-amber-50/80 dark:bg-gray-800 px-3 py-2 text-sm">
          {tentative ? (
            <>
              <b className="text-amber-800 dark:text-amber-200">あらすじを段落に分けて、段階に仮に割り振りました</b>
              <span className="text-xs text-gray-700 dark:text-gray-300">
                {filled}段落を位置から割り振っています（点線の段落）。{undec.length ? `${undec.length}段落は段階が決まっていません。` : ''}違うところは段落の下で選び直してください。文章は一字も変えていません。
              </span>
              <span className="flex-1" />
              <button type="button" onClick={() => setReading(true)} className={toolBtn.replace('text-sm', 'text-xs')}>一続きで読む</button>
              {filled < stages.length && filled > 0 && (
                <button type="button" onClick={splitSentences} className={toolBtn.replace('text-sm', 'text-xs')} title="句点の位置で段階の数まで分けます。AIは使いません">文の切れ目で段階ごとに分ける</button>
              )}
              <button type="button" disabled={ai.isAssignBusy} onClick={() => void ai.reassign()} className={toolBtn.replace('text-sm', 'text-xs')} title="押したときに1回だけAIを使います。文章は変えません">
                {ai.isAssignBusy ? <><Loader2 className="inline h-3 w-3 mr-1 animate-spin" aria-hidden="true" />振り分けています…</> : 'AIで内容から振り分け直す'}
              </button>
              <button type="button" onClick={confirmAll} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-xs font-bold">この割り振りで決める</button>
            </>
          ) : (
            <>
              <b className="text-amber-800 dark:text-amber-200">段階の決まっていない段落が{undec.length}つあります</b>
              <span className="text-xs text-gray-700 dark:text-gray-300">下の「段階未定」の段落を、どこかの段階に移してください（そのままでも保存はできます）。</span>
            </>
          )}
        </div>
      )}

      {/* 道具 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-gray-400">あらすじ全体</span>
        <button type="button" disabled={busyWhole} onClick={() => void ai.proposeWhole('fromPlot')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60">
          {busyWhole ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busyWhole ? 'AIが考えています…' : '構成から全段落を書いてもらう'}
        </button>
        {project.chapters.length > 0 && <button type="button" disabled={busyWhole} onClick={() => void ai.proposeWhole('fromChapters')} className={toolBtn}>章からまとめ直す</button>}
        {filled > 0 && (
          <span className="relative" data-syn-menu>
            <button type="button" disabled={busyWhole} aria-expanded={menu} onClick={() => setMenu(v => !v)} className={`${toolBtn} inline-flex items-center gap-1`}>文体を整える<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
            {menu && (
              <div role="menu" className="absolute left-0 top-full mt-1 z-20 w-60 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1.5 shadow-xl">
                {([['readable', '読みやすく', '文を短く、つながりをはっきり'], ['summary', '要約する', `目安の${target}字前後まで縮める`], ['engaging', '引き込む', '先を読みたくなる語り口に']] as [WholeMode, string, string][]).map(([m, l, d]) => (
                  <button key={m} type="button" role="menuitem" onClick={() => { setMenu(false); void ai.proposeWhole(m); }} className="w-full text-left rounded-lg px-2.5 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-700">
                    {l}<span className="block text-[11px] text-gray-500">{d}</span>
                  </button>
                ))}
              </div>
            )}
          </span>
        )}
        <span className="flex-1" />
        {filled > 0 && (
          <button type="button" disabled={ai.isFsBusy} onClick={() => void ai.pickForeshadow()} className={toolBtn}>
            {ai.isFsBusy ? '拾っています…' : temp.fs ? '伏線の候補を拾い直す' : '伏線の候補を拾う'}
          </button>
        )}
        <button type="button" onClick={() => setReading(true)} className={toolBtn}>全体を一続きで読む</button>
      </div>

      {/* 届いたあらすじ案 */}
      {!comparing && plans.map(r => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300">{r.label}が届いています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">今の段落は書き換えません。レールの上で段階ごとに比べて入れ替えられます。{r.synopsisPlan.structure !== s ? '（今とは違う構成の枠組みの案です）' : ''}</span>
          <span className="flex-1" />
          <button type="button" disabled={r.synopsisPlan.structure !== s} onClick={() => updateSynopsisRailTemp(pid, prev => ({ ...prev, compareId: r.id, used: [] }))} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs disabled:opacity-50">レールの上で比べる</button>
          <button type="button" onClick={() => openResult(r.id)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs">一覧で見る</button>
          <button type="button" onClick={() => discardResult(r.id)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs">破棄</button>
        </div>
      ))}
      {comparing && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ai-400 bg-ai-50/70 dark:bg-gray-800 px-3 py-2 text-sm">
          <b className="text-ai-700 dark:text-ai-300">{comparing.label}と比べています</b>
          <span className="text-xs text-gray-600 dark:text-gray-400">点線の枠が案です（残り{planLeft.length}段階）。入れ替えても「元に戻す」で戻せます。</span>
          <span className="flex-1" />
          <button type="button" disabled={!planLeft.some(st => !stageParas(rail, st.key).some(p => p.text.trim()))} onClick={() => takeStages(planLeft.filter(st => !stageParas(rail, st.key).some(p => p.text.trim())).map(st => st.key), '空の段階に入れました')} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs disabled:opacity-40">空の段階だけ採用</button>
          <button type="button" disabled={!planLeft.length} onClick={() => takeStages(planLeft.map(st => st.key), `${planLeft.length}段階を入れ替えました`)} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs disabled:opacity-40">残りを全部採用</button>
          <button type="button" onClick={endCompare} className="px-3 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs">比べ終える</button>
        </div>
      )}

      {/* 段落レール */}
      <section aria-label="段落レール" className="space-y-2.5">
        <div className={`hidden md:grid gap-2.5 px-1 text-[11px] text-gray-500 ${grid}`}>
          <span>構成の段階</span><span>あらすじの段落</span>{showMemo && <span>構成の駅のメモ（読むだけ）</span>}
        </div>
        {stages.map((st, si) => {
          const color = STAGE_COLORS[si % STAGE_COLORS.length];
          const items = rail.map((p, i) => ({ p, i })).filter(({ p }) => p.stage === st.key);
          const on = sel?.kind === 'paragraph' && rail[sel.index]?.stage === st.key;
          const plan = comparing && comparing.synopsisPlan.fields[st.key] && !temp.used.includes(st.key) ? comparing.synopsisPlan.fields[st.key] : null;
          const nk = newKey(st.key);
          const newProp = temp.props[nk];
          const newBusy = ai.isParaBusy(nk);
          const drift = showMemo ? memoDrift(project, rail, st.key) : [];
          const L = items.reduce((a, { i }) => a + lenOf(i), 0);
          return (
            <div key={st.key} className={`grid grid-cols-1 gap-2.5 items-start ${grid}`}>
              <button
                type="button"
                onClick={() => (items[0] ? selectPara(items[0].i, true) : undefined)}
                className={`self-stretch text-left rounded-lg px-2.5 py-2 ${on ? 'ring-2 ring-ai-500' : ''}`}
                style={{ borderLeft: `5px solid ${color}`, background: `${color}14` }}
                title={items[0] ? 'この段階の最初の段落を選ぶ' : undefined}
              >
                <b className="block text-[15px] font-['Noto_Serif_JP']" style={{ color }}>{st.label}</b>
                <span className="block text-[11px] text-gray-500">{STAGE_HINTS[st.key]?.desc}</span>
                <span className="block text-[11px] text-gray-500 mt-1">{items.filter(x => x.p.text.trim()).length}段落・{L}字</span>
              </button>
              <div className="space-y-1.5 min-w-0">
                {items.map(({ p, i }) => paraBox(p, i))}
                {!items.length && !newProp && !newBusy && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed px-2.5 py-2 text-xs text-gray-500" style={{ borderColor: `${color}66` }}>
                    この段階の段落がまだありません
                    <button type="button" onClick={() => void ai.proposePara({ stage: st.key }, 'write')} className={priBtn}>構成メモから書いてもらう</button>
                    <button type="button" onClick={() => addPara(st.key)} className={smallBtn}>自分で書く</button>
                  </div>
                )}
                {newBusy && <p className="rounded-lg border-2 border-dashed border-ai-300 p-2 text-xs text-gray-600 dark:text-gray-300"><Loader2 className="inline h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />AIが「{st.label}」の段落を考えています…</p>}
                {newProp && !newBusy && (
                  <div className="rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-1.5">
                    <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">AIの案（{newProp.note}）</span>
                    <p className="font-['Noto_Serif_JP'] text-sm leading-[1.9] text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{newProp.text}</p>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => takeProp(nk)} className={priBtn}>採用</button>
                      <button type="button" onClick={() => dropProp(nk)} className={smallBtn}>捨てる</button>
                    </div>
                  </div>
                )}
                {plan && (
                  <div className="rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-1.5">
                    <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">{comparing?.label}</span>
                    <p className="font-['Noto_Serif_JP'] text-sm leading-[1.9] text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{plan}</p>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => takeStages([st.key], `「${st.label}」を案に入れ替えました`)} className={priBtn}>{items.length ? 'この段階を入れ替える' : '採用'}</button>
                      <button type="button" onClick={() => markUsed([st.key])} className={smallBtn}>今のままにする</button>
                    </div>
                  </div>
                )}
                {items.length > 0 && <button type="button" onClick={() => addPara(st.key)} className="px-2.5 py-0.5 rounded-md border border-dashed border-gray-300 dark:border-gray-600 text-[11px] text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700">＋ この段階に段落を足す</button>}
              </div>
              {showMemo && (
                <div className="self-stretch rounded-lg bg-gray-50 dark:bg-gray-900/40 px-2.5 py-2 text-xs leading-relaxed text-gray-600 dark:text-gray-300" style={{ borderLeft: `3px solid ${color}80` }}>
                  <b className="block text-[11px] text-gray-800 dark:text-gray-100 mb-0.5">構成メモ（{st.label}）</b>
                  {stageText(project, st.key).trim() || <span className="text-gray-400">（構成の駅でまだ書いていません）</span>}
                  {drift.length > 0 && <span className="block mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">△ メモの「{drift.join('」「')}」が、あらすじに出てきません</span>}
                </div>
              )}
            </div>
          );
        })}
        {undec.length > 0 && (
          <div className={`grid grid-cols-1 gap-2.5 items-start ${grid}`}>
            <div className="self-stretch rounded-lg px-2.5 py-2 border-l-[5px] border-dashed border-gray-400 bg-gray-50 dark:bg-gray-900/40">
              <b className="block text-[15px] text-gray-600 dark:text-gray-300 font-['Noto_Serif_JP']">段階未定</b>
              <span className="block text-[11px] text-gray-500">どこにも入らなかった段落</span>
            </div>
            <div className="space-y-1.5 min-w-0">{rail.map((p, i) => ({ p, i })).filter(({ p }) => !p.stage).map(({ p, i }) => paraBox(p, i))}</div>
            {showMemo && <div />}
          </div>
        )}
      </section>

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-sky-400 bg-sky-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（章立てへ進む前に）</h2>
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
          <button type="button" onClick={() => onNavigateToStep?.('chapter')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">章立ての駅へ →</button>
        </div>
      </section>

      {reading && <ReadDialog project={project} rail={rail} onClose={() => setReading(false)} />}
    </div>
  );
};

const ReadDialog: React.FC<{ project: Project; rail: RailPara[]; onClose: () => void }> = ({ project, rail, onClose }) => {
  const { showSuccess } = useToast();
  const first = useRef<HTMLButtonElement>(null);
  const stages = stagesOf(structureOf(project));
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const paras = rail.filter(p => p.text.trim());
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="syn-read-title" className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-gray-800 p-5 gap-3 shadow-2xl font-['Noto_Sans_JP']">
        <h2 id="syn-read-title" className="text-lg font-bold text-gray-900 dark:text-white">あらすじを一続きで読む</h2>
        <p className="text-xs text-gray-500">{railLength(rail)}字。保存されるのはこの形の1つの文章です（段落の間は空行）。</p>
        <div className="flex-1 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 px-4 py-3 font-['Noto_Serif_JP'] text-base leading-loose text-gray-900 dark:text-gray-100">
          {paras.length ? paras.map((p, i) => (
            <p key={i} className="mb-3 indent-4">
              <span className="mr-2 font-['Noto_Sans_JP'] text-[10px] text-gray-400 indent-0">{p.stage ? stages.find(x => x.key === p.stage)?.label : '未定'}</span>
              {p.text.trim()}
            </p>
          )) : <p className="text-sm text-gray-500">まだ何もありません</p>}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(project.synopsis ?? '').then(() => showSuccess('コピーしました')).catch(() => undefined); }} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">文章をコピー</button>
          <button ref={first} type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">閉じる</button>
        </div>
      </div>
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const SynopsisStation: React.FC<SynopsisRailProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <SynopsisRail key={currentProject.id} {...props} /> : null;
};
