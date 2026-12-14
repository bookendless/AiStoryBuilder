/**
 * 新UIの物語の種の駅：一文企画書。
 * - 6つの問い（テーマ・舞台・物語の引き・主人公の目標・主要な障害・結末）に答えると、上の一文企画書がその場で組み上がる
 * - 色の付いた語を押すと、その問いへ。問いごとに AI の案を3つ（違う方向）・例・字数オーバーなら縮めた案
 * - 種ぜんたいでは「種の強さ」（5つの見方）と「企画を3案まるごと」を比べて、欄ごとに選べる
 * 保存先は今までと同じ project.plot の6欄。AIの案はどれも点線で出し、入れたときだけ変わる（元に戻せる）。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles, Sprout, Stethoscope, X } from 'lucide-react';
import type { Step } from '../../App';
import type { Project } from '../../types/project/project';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import { ProjectSettingsModal } from '../ProjectSettingsModal';
import {
  SAMPLES,
  SEED_FIELDS,
  SEED_KEYS,
  SeedAlt,
  SeedField,
  SeedKey,
  clip,
  fieldOf,
  filledCount,
  isFilled,
  loglineParts,
  seedValue,
  weakest,
} from './seedModel';
import { clearSeedProposal, selectSeedField, showSeedProposal, updateSeedTemp, useSeedTemp } from './seedStore';
import { useSeedAI } from './useSeedAI';
import { useSeedOps } from './useSeedOps';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { clearStationSelection, useStationSelection } from './selection';

const STATION_COLOR = '#8b5cf6';
const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const aiChip = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-ai-500 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-50';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const priBtn = 'px-2 py-0.5 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-[11px] disabled:opacity-50';
const toolBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60';
const propBox = 'rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-1.5';

interface SeedBoardProps {
  onNavigateToStep?: (step: Step) => void;
}

/** 打っている間の欄の中身。少し止まったら・離れたら保存する */
function useLiveSeed(project: Project, editField: (k: SeedKey, v: string) => void) {
  const [local, setLocal] = useState<Partial<Record<SeedKey, string>>>({});
  const localRef = useRef(local);
  localRef.current = local;
  const timers = useRef<Partial<Record<SeedKey, ReturnType<typeof setTimeout>>>>({});
  const editRef = useRef(editField);
  editRef.current = editField;
  const savedRef = useRef(project.plot);
  savedRef.current = project.plot;

  const change = useCallback((k: SeedKey, v: string) => {
    setLocal(prev => ({ ...prev, [k]: v }));
    const t = timers.current[k];
    if (t) clearTimeout(t);
    timers.current[k] = setTimeout(() => { delete timers.current[k]; editRef.current(k, v); }, 700);
  }, []);

  const blur = useCallback((k: SeedKey) => {
    const t = timers.current[k];
    if (t) { clearTimeout(t); delete timers.current[k]; }
    const v = localRef.current[k];
    if (v !== undefined && v !== seedValue(savedRef.current, k)) editRef.current(k, v);
    setLocal(prev => { const next = { ...prev }; delete next[k]; return next; });
  }, []);

  // 画面を離れるときは、打ちかけを保存する
  useEffect(() => () => {
    for (const k of Object.keys(timers.current) as SeedKey[]) {
      clearTimeout(timers.current[k]);
      const v = localRef.current[k];
      if (v !== undefined) editRef.current(k, v);
    }
  }, []);

  /** 打っている欄はその中身、ほかは保存されている中身 */
  const plot = { ...project.plot, ...local };
  /** 外から入れた（AIの案など）ときは、打ちかけを捨てて新しい中身を見せる */
  const drop = useCallback((k: SeedKey) => {
    const t = timers.current[k];
    if (t) { clearTimeout(t); delete timers.current[k]; }
    setLocal(prev => { const next = { ...prev }; delete next[k]; return next; });
  }, []);
  return { plot, change, blur, drop };
}

export const SeedBoard: React.FC<SeedBoardProps> = ({ onNavigateToStep }) => {
  const { currentProject } = useProject();
  const project = currentProject as Project;
  const { showSuccess } = useToast();
  const ops = useSeedOps();
  const ai = useSeedAI();
  const temp = useSeedTemp(project.id);
  const sel = useStationSelection();
  const live = useLiveSeed(project, ops.editField);
  const plot = live.plot;
  const [sampleOpen, setSampleOpen] = useState<SeedKey | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(true);
  const seedsRef = useRef<HTMLElement>(null);

  const selected = sel?.kind === 'seedField' ? sel.key : null;
  const n = filledCount(plot);

  // Esc で選択を外す（欄の中では外さない）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || sel?.kind !== 'seedField') return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('textarea,input,select,[role="dialog"]')) return;
      clearStationSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel]);

  // 3案が届いたら見える所へ
  const seedsCount = temp.seeds?.length ?? 0;
  useEffect(() => {
    if (seedsCount) seedsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [seedsCount]);

  const take = (k: SeedKey, alt: SeedAlt) => {
    live.drop(k);
    ops.setFields({ [k]: alt.text }, `「${fieldOf(k).label}」に入れました`);
    clearSeedProposal(project.id, k, true);
  };

  const fixFromDiag = (k: SeedKey, note: string) => {
    selectSeedField(k, true);
    void ai.one(k, 'strengthen', note);
  };

  // ---- 3案 ----
  const seeds = temp.seeds;
  const takeSeedField = (i: number, k: SeedKey) => {
    const plan = seeds?.[i];
    if (!plan) return;
    live.drop(k);
    ops.setFields({ [k]: plan[k] }, `案${i + 1}の「${fieldOf(k).label}」を入れました`);
    updateSeedTemp(project.id, prev => ({ ...prev, used: { ...prev.used, [`${i}:${k}`]: true } }));
  };
  const takeSeedAll = (i: number) => {
    const plan = seeds?.[i];
    if (!plan) return;
    const patch: Partial<Record<SeedKey, string>> = {};
    for (const k of SEED_KEYS) { if (plan[k]) { patch[k] = plan[k]; live.drop(k); } }
    ops.setFields(patch, `案${i + 1}「${plan.name}」をまるごと入れました`);
    updateSeedTemp(project.id, prev => ({ ...prev, seeds: null, used: {} }));
  };

  // ---- 一文企画書 ----
  const logline = temp.logline;
  const busyPolish = ai.busy('polish');
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => showSuccess('コピーしました'), () => undefined);
  };

  // ---- 点検 ----
  type Check = GateCheck & { action?: { label: string; run: () => void } };
  const firstEmpty = (keys: SeedKey[]) => keys.find(k => !isFilled(plot, k));
  const altsFor = (k: SeedKey) => ({ label: `${fieldOf(k).label}の案を3つ`, run: () => { selectSeedField(k, true); void ai.alts(k); } });
  const checks: Check[] = gateChecks('plot1', { ...project, plot: { ...project.plot, ...plot } }).map(c => {
    if (c.status === 'ok') return c;
    if (/テーマか舞台/.test(c.text)) { const k = firstEmpty(['theme', 'setting']); return k ? { ...c, action: altsFor(k) } : c; }
    if (/目標か障害/.test(c.text)) { const k = firstEmpty(['protagonistGoal', 'mainObstacle']); return k ? { ...c, action: altsFor(k) } : c; }
    if (/結末/.test(c.text)) return { ...c, action: altsFor('ending') };
    if (c.tool) { const tool = c.tool; return { ...c, action: { label: '世界観を開く', run: () => requestOpenTool(tool) } }; }
    return c;
  });
  const empties = SEED_FIELDS.filter(f => !isFilled(plot, f.key));
  checks.splice(3, 0, empties.length
    ? { status: 'optional', text: `任意：一文企画書の空き（${empties.map(f => f.label).join('・')}）`, action: { label: '空いている問いへ', run: () => selectSeedField(empties[0].key, true) } }
    : { status: 'ok', text: '一文企画書がつながった' });
  const weak = temp.diag ? weakest(temp.diag) : undefined;
  checks.splice(4, 0, weak
    ? { status: 'ok', text: `種の強さを診た（いちばん弱いのは「${weak.label}」）` }
    : { status: 'optional', text: '任意：種の強さをAIに診てもらう', action: { label: '種の強さを診てもらう', run: () => { setDiagOpen(true); void ai.diagnose(); } } });
  const okN = checks.filter(c => c.status === 'ok').length;
  const needN = checks.filter(c => c.status !== 'optional').length;

  const imageCount = project.imageBoard?.length ?? 0;
  const genre = project.mainGenre || project.genre;

  // ---- 問いのカード ----
  const card = (f: SeedField) => {
    const k = f.key;
    const v = seedValue(plot, k);
    const on = selected === k;
    const over = v.length > f.max;
    const alts = temp.alts[k];
    const prop = temp.props[k];
    const busy = ai.fieldBusy(k);
    return (
      <div
        key={k}
        data-seed-card={k}
        onClick={e => { if (!(e.target as HTMLElement).closest('button,textarea')) selectSeedField(k); }}
        className={`rounded-xl border bg-white dark:bg-gray-800 p-3 space-y-2 border-l-4 ${on ? 'border-ai-500 ring-2 ring-ai-500' : 'border-gray-200 dark:border-gray-700'}`}
        style={{ borderLeftColor: f.color }}
      >
        <div className="flex items-baseline gap-2">
          <b className="text-[15px] font-['Noto_Serif_JP'] text-gray-900 dark:text-white">{f.label}</b>
          <span className="flex-1 text-xs text-gray-600 dark:text-gray-300">{f.question}</span>
          <span className={`text-[11px] ${over ? 'text-red-600 font-bold' : 'text-gray-400'}`}>{v.length}/{f.max}</span>
        </div>
        <textarea
          data-seed={k}
          aria-label={f.label}
          value={v}
          placeholder={f.hint}
          rows={k === 'setting' || k === 'hook' || k === 'ending' ? 3 : 2}
          onChange={e => live.change(k, e.target.value)}
          onFocus={() => { if (selected !== k) selectSeedField(k); }}
          onBlur={() => live.blur(k)}
          className={`w-full rounded-md border bg-white dark:bg-gray-900 px-2 py-1.5 text-sm leading-relaxed text-gray-900 dark:text-gray-100 resize-y ${v.trim() ? 'border-gray-300 dark:border-gray-600' : 'border-dashed border-amber-400'}`}
        />
        {busy && <p className="text-xs text-gray-500"><Loader2 className="inline h-3 w-3 animate-spin mr-1" aria-hidden="true" />考えています…</p>}
        {alts && !busy && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ai-700 dark:text-ai-300 font-bold">AIの案（押すと下に出ます）</span>
            {alts.map((a, i) => (
              <button key={i} type="button" aria-pressed={prop === a} onClick={() => showSeedProposal(project.id, k, a)} className={`${chip} ${prop === a ? 'border-ai-500 bg-ai-100 dark:bg-gray-700 text-ai-800 dark:text-ai-200' : chipOff} text-left`}>
                <b>{a.dir}</b>：{clip(a.text, 26)}
              </button>
            ))}
            <button type="button" className={smallBtn} onClick={() => clearSeedProposal(project.id, k, true)}>閉じる</button>
          </div>
        )}
        {prop && (
          <div className={propBox}>
            <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">{prop.dir}（今の欄は変えていません）</span>
            <p className="text-sm text-gray-900 dark:text-gray-100 whitespace-pre-wrap">{prop.text}</p>
            {prop.text.length > f.max && <p className="text-[11px] text-red-600">{prop.text.length}字で、上限の{f.max}字を超えています</p>}
            <div className="flex gap-1">
              <button type="button" className={priBtn} onClick={() => take(k, prop)}>{v.trim() ? '置き換える' : '入れる'}</button>
              <button type="button" className={smallBtn} onClick={() => clearSeedProposal(project.id, k)}>捨てる</button>
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={aiChip} disabled={busy} title="押したときに1回だけAIを使います" onClick={() => { selectSeedField(k); void ai.alts(k); }}>
            <Sparkles className="h-3 w-3" aria-hidden="true" />{v.trim() ? '違う方向の案を3つ' : '案を3つ'}
          </button>
          <button type="button" aria-expanded={sampleOpen === k} className={`${chip} ${chipOff}`} onClick={() => setSampleOpen(s => (s === k ? null : k))}>例を見る</button>
          {over && <button type="button" className={aiChip} disabled={busy} title="押したときに1回だけAIを使います" onClick={() => void ai.one(k, 'shorten')}>{f.max}字に縮めた案</button>}
        </div>
        {sampleOpen === k && (
          <div className="rounded-lg bg-gray-50 dark:bg-gray-900/50 p-2 space-y-1">
            <span className="block text-[11px] text-gray-500">ほかの作品の例（押すと案として出ます）</span>
            {SAMPLES[k].map(s => (
              <button key={s} type="button" onClick={() => { showSeedProposal(project.id, k, { dir: '例から', text: s }); setSampleOpen(null); }} className="block w-full text-left rounded-md px-2 py-1 text-xs text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800">{s}</button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg text-white" style={{ background: STATION_COLOR }}><Sprout className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">物語の種</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">6つの問いに答えて、一文の企画書にする</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {n}/6 の問いに答えた・点検 {okN}/{needN}
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full" style={{ width: `${(n / 6) * 100}%`, background: STATION_COLOR }} />
          </span>
        </span>
      </div>

      {/* 始発から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">始発から</span>
        <button type="button" className={`${chip} ${chipOff} max-w-[20rem] truncate`} onClick={() => setSettingsOpen(true)}>題：{project.title || '無題'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => setSettingsOpen(true)}>{genre || 'ジャンル未設定'}・{project.targetReader || '読者未設定'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('imageBoard')}>イメージボード {imageCount}枚</button>
      </div>

      {/* 種ぜんたいの道具 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-gray-400">種ぜんたい</span>
        <button type="button" disabled={ai.busy('seeds')} onClick={() => void ai.wholeSeeds()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60" title="押したときに1回だけAIを使います">
          {ai.busy('seeds') ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {ai.busy('seeds') ? '考えています…' : '今の種から、企画を3案まるごと'}
        </button>
        <button type="button" disabled={ai.busy('diag') || !n} onClick={() => { setDiagOpen(true); void ai.diagnose(); }} className={toolBtn} title={n ? '押したときに1回だけAIを使います' : 'どれか一つ書くと診てもらえます'}>
          {ai.busy('diag') ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Stethoscope className="h-4 w-4" aria-hidden="true" />}
          {ai.busy('diag') ? '診ています…' : temp.diag ? '種の強さを診直す' : '種の強さを診てもらう'}
        </button>
      </div>

      {/* 一文企画書 */}
      <section aria-label="一文企画書" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-2.5" style={{ borderTop: `4px solid ${STATION_COLOR}` }}>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[11px] font-bold tracking-wider" style={{ color: STATION_COLOR }}>一文企画書</span>
          <b className="text-gray-900 dark:text-white font-['Noto_Serif_JP']">{project.title || '無題'}</b>
          <span className="text-xs text-gray-500">{genre || 'ジャンル未設定'}／{project.targetReader || '読者未設定'}</span>
        </div>
        <p className="text-[17px] leading-[2.1] font-['Noto_Serif_JP'] text-gray-800 dark:text-gray-100" aria-live="polite">
          {loglineParts(plot).map((p, i) => p.kind === 'text'
            ? <span key={i}>{p.text}</span>
            : (
              <button
                key={i}
                type="button"
                onClick={() => selectSeedField(p.key, true)}
                aria-label={`${fieldOf(p.key).label}：${p.empty ? '空き' : p.text}`}
                title={`${fieldOf(p.key).label}を${p.empty ? '書く' : '直す'}`}
                className={`mx-0.5 px-0.5 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${p.empty ? 'border border-dashed border-gray-400 text-gray-400 text-sm px-1.5' : 'hover:bg-gray-100 dark:hover:bg-gray-700'} ${selected === p.key ? 'bg-ai-100 dark:bg-gray-700' : ''}`}
                style={p.empty ? undefined : { borderBottom: `2px solid ${fieldOf(p.key).color}` }}
              >
                {p.empty ? `［${fieldOf(p.key).label}］` : p.text}
              </button>
            ))}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {!logline && (
            <button type="button" className={aiChip} disabled={busyPolish || n < 4} onClick={() => void ai.polish()} title={n < 4 ? '問いに4つ以上答えると使えます' : '押したときに1回だけAIを使います'}>
              {busyPolish ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}
              {busyPolish ? '磨いています…' : 'AIで自然な一文に磨く'}
            </button>
          )}
          <span className="text-xs text-gray-500">色の付いた語を押すと、その問いへ。欄を直すと、この文もすぐ変わります。</span>
        </div>
        {logline && (
          <div className={propBox}>
            <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">AIが磨いた一文（今の欄は変えていません）</span>
            <p className="font-['Noto_Serif_JP'] text-[15px] leading-relaxed text-gray-900 dark:text-gray-100">{logline}</p>
            {project.description?.trim() && <p className="text-[11px] text-gray-500">今の紹介文：{clip(project.description, 60)}（入れると置き換わります）</p>}
            <div className="flex gap-1">
              <button type="button" className={priBtn} onClick={() => { ops.setDescription(logline, '作品の紹介文に入れました'); updateSeedTemp(project.id, prev => ({ ...prev, logline: null })); }}>作品の紹介文に入れる</button>
              <button type="button" className={smallBtn} onClick={() => copy(logline)}>コピー</button>
              <button type="button" className={smallBtn} onClick={() => updateSeedTemp(project.id, prev => ({ ...prev, logline: null }))}>捨てる</button>
            </div>
          </div>
        )}
      </section>

      {/* 種の強さ */}
      {temp.diag && diagOpen && (
        <section aria-label="種の強さ" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <b className="text-sm text-gray-900 dark:text-white">種の強さ</b>
            <span className="flex-1 text-xs text-gray-500">AIの見立て。点数ではなく、直す順番の目安です</span>
            <button type="button" aria-label="閉じる" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700" onClick={() => setDiagOpen(false)}><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
          {temp.diag.map(d => (
            <div key={d.key} className="grid grid-cols-[6.5em_5rem_minmax(0,1fr)] sm:grid-cols-[6.5em_6rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
              <span className="font-bold text-gray-800 dark:text-gray-100">{d.label}</span>
              <span className="h-2 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden" title={`${d.score}/5`}>
                <span className="block h-full" style={{ width: `${d.score * 20}%`, background: d.score <= 2 ? '#dc2626' : d.score === 3 ? '#d97706' : '#059669' }} />
              </span>
              <span className="text-gray-700 dark:text-gray-300">{d.comment}</span>
              {d.score <= 3
                ? <button type="button" className={`${smallBtn} col-start-3 sm:col-start-auto justify-self-start`} disabled={ai.fieldBusy(d.field)} onClick={() => fixFromDiag(d.field, `${d.label}：${d.comment}`)}>「{fieldOf(d.field).label}」を強める案</button>
                : <span className="hidden sm:block" />}
            </div>
          ))}
        </section>
      )}

      {/* 企画の3案 */}
      {seeds && (
        <section ref={seedsRef} aria-label="企画の3案" className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-2 scroll-mt-4">
          <div className="flex items-center gap-2">
            <b className="text-sm text-gray-900 dark:text-white">企画の3案</b>
            <span className="flex-1 text-xs text-gray-500">今の種から、違う方向に3つ。欄ごとに選べます（今の欄は変えていません）</span>
            <button type="button" className={smallBtn} onClick={() => updateSeedTemp(project.id, prev => ({ ...prev, seeds: null, used: {} }))}>比べ終える</button>
          </div>
          <div className="overflow-x-auto">
            <div className="grid gap-2 min-w-[760px]" style={{ gridTemplateColumns: `repeat(${seeds.length + 1}, minmax(0, 1fr))` }}>
              <div className="rounded-lg bg-gray-50 dark:bg-gray-900/50 p-2 space-y-1.5">
                <span className="block text-[11px] font-bold text-gray-500">今の種</span>
                {SEED_FIELDS.map(f => (
                  <div key={f.key} className="text-xs text-gray-800 dark:text-gray-200">
                    <small className="block text-[10px]" style={{ color: f.color }}>{f.label}</small>
                    {isFilled(plot, f.key) ? seedValue(plot, f.key) : <span className="text-gray-400">（空き）</span>}
                  </div>
                ))}
              </div>
              {seeds.map((s, i) => (
                <div key={i} className="rounded-lg border-2 border-dashed border-ai-300 p-2 space-y-1.5">
                  <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">案{i + 1}：{s.name}</span>
                  {SEED_FIELDS.map(f => {
                    const used = !!temp.used[`${i}:${f.key}`];
                    const same = !s[f.key] || seedValue(plot, f.key) === s[f.key];
                    return (
                      <div key={f.key} className={`text-xs text-gray-800 dark:text-gray-200 ${used ? 'opacity-60' : ''}`}>
                        <small className="block text-[10px]" style={{ color: f.color }}>{f.label}</small>
                        {s[f.key] || <span className="text-gray-400">（なし）</span>}
                        <button type="button" disabled={used || same} onClick={() => takeSeedField(i, f.key)} className={`${smallBtn} block mt-0.5`}>
                          {used ? '入れました' : same ? '同じ' : isFilled(plot, f.key) ? '入れ替える' : '入れる'}
                        </button>
                      </div>
                    );
                  })}
                  <button type="button" className={`${priBtn} w-full py-1`} onClick={() => takeSeedAll(i)}>この案をまるごと入れる</button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 6つの問い */}
      <section aria-label="6つの問い" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 items-start">
        {SEED_FIELDS.map(card)}
      </section>

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-sky-400 bg-sky-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（キャラクターへ進む前に）</h2>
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
          <button type="button" onClick={() => onNavigateToStep?.('character')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">キャラクターの駅へ →</button>
        </div>
      </section>

      <ProjectSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} project={project} />
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const SeedStation: React.FC<SeedBoardProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <SeedBoard key={currentProject.id} {...props} /> : null;
};
