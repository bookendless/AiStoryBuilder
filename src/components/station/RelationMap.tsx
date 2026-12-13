/**
 * キャスト表の「相関」：人物を楕円に並べ、関係を線で結ぶ。
 * - 丸から丸へドラッグすると線を引き、離したところで関係（と相手から見た関係）と呼び方を選ぶ
 * - 相手からの見え方が違う関係（すれ違い）は、線を真ん中で2色に分け「≠」を付ける
 * - 線を押すと下の欄で直せる。AIの関係の案は点線で出し、加える・見送るを選ぶ
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Project } from '../../types/project/project';
import type { Character } from '../../types/project/character';
import { GROUPS, LinkInput, REL_TYPES, RelPair, RelType, circleOrder, findPair, groupOf, isSplit, relCount, relInfo, relPairs } from './castModel';
import { updateCastTemp, useCastTemp } from './castStore';
import { useCastOps } from './useCastOps';
import { useCastAI } from './useCastAI';
import { requestCompanion, setStationSelection, useStationSelection } from './selection';

const W = 800;
const H = 420;
const NODE_R = 24;
const smallBtn = 'px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const priBtn = 'px-2.5 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs disabled:opacity-50';
const field = 'rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm px-2 py-1';

type Pt = [number, number];

interface Pick {
  from: string;
  to: string;
  x: number;
  y: number;
  type: RelType | null;
  split: boolean;
  reverse: RelType | null;
  callA: string;
  callB: string;
}

/** 円（楕円）の上に並べる。つながる人が隣り合い、線の交差が少ない順にする。主人公はいちばん上 */
function layout(chars: readonly Character[], links: readonly (readonly [string, string])[]): Record<string, Pt> {
  const pos: Record<string, Pt> = {};
  const n = chars.length;
  const lead = chars.find(c => groupOf(c) === 'lead')?.id;
  const order = circleOrder(chars.map(c => c.id), links, lead);
  const rx = n > 8 ? 330 : n > 5 ? 310 : 280;
  const ry = n > 8 ? 160 : 150;
  order.forEach((id, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n);
    pos[id] = [W / 2 + rx * Math.cos(a), H / 2 + ry * Math.sin(a)];
  });
  return pos;
}

/** 少しだけ曲げた線 */
function curve(a: Pt, b: Pt) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  const bend = Math.max(12, Math.min(34, L * 0.1)) * 2;
  const c: Pt = [(a[0] + b[0]) / 2 - (dy / L) * bend, (a[1] + b[1]) / 2 + (dx / L) * bend];
  const at = (t: number): Pt => [
    (1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0],
    (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1],
  ];
  return { c, at };
}

interface Box { x: number; y: number; w: number; h: number }
const hits = (p: Box, q: Box) => Math.abs(p.x - q.x) * 2 < p.w + q.w + 4 && Math.abs(p.y - q.y) * 2 < p.h + q.h + 2;

interface EdgeItem {
  key: string;
  a: string;
  b: string;
  typeA: RelType;
  typeB: RelType;
  proposal: boolean;
  /** ラベルの位置（お互い同じなら1つ、すれ違いなら [a側, b側]）と ≠ の位置 */
  labels: Pt[];
  mid: Pt;
}

/** ラベルが人物の丸・名前やほかのラベルと重ならないよう、線に沿って位置をずらす */
function placeEdges(edges: Omit<EdgeItem, 'labels' | 'mid'>[], pos: Record<string, Pt>, names: Record<string, string>): EdgeItem[] {
  const placed: Box[] = [];
  for (const [id, [x, y]] of Object.entries(pos)) {
    placed.push({ x, y, w: NODE_R * 2 + 4, h: NODE_R * 2 + 4 });
    placed.push({ x, y: y + NODE_R + 13, w: (names[id] ?? '').length * 12 + 8, h: 16 });
  }
  const pickT = (at: (t: number) => Pt, ts: number[], w: number): Pt => {
    for (const t of ts) {
      const p = at(t);
      const box = { x: p[0], y: p[1], w, h: 22 };
      if (!placed.some(q => hits(box, q))) { placed.push(box); return p; }
    }
    const p = at(ts[0]);
    placed.push({ x: p[0], y: p[1], w, h: 22 });
    return p;
  };
  return edges.map(e => {
    const { at } = curve(pos[e.a], pos[e.b]);
    const mid = at(0.5);
    if (e.typeA === e.typeB) {
      return { ...e, mid, labels: [pickT(at, [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73], e.proposal ? 84 : 68)] };
    }
    placed.push({ x: mid[0], y: mid[1], w: 20, h: 20 });
    return { ...e, mid, labels: [pickT(at, [0.3, 0.24, 0.36, 0.19, 0.41], 78), pickT(at, [0.7, 0.76, 0.64, 0.81, 0.59], 78)] };
  });
}

const Pill: React.FC<{ at: Pt; w: number; text: string; color: string }> = ({ at, w, text, color }) => (
  <>
    <rect x={at[0] - w / 2} y={at[1] - 11} width={w} height={22} rx={11} className="fill-white dark:fill-gray-800" stroke={color} />
    <text x={at[0]} y={at[1] + 4} textAnchor="middle" fontSize={11} fill={color}>{text}</text>
  </>
);

interface EdgeProps {
  e: EdgeItem;
  pos: Record<string, Pt>;
  nameA: string;
  nameB: string;
  selected?: boolean;
  dim?: boolean;
  onPick?: () => void;
}

const Edge: React.FC<EdgeProps> = ({ e, pos, nameA, nameB, selected, dim, onPick }) => {
  const a = pos[e.a];
  const b = pos[e.b];
  const { c } = curve(a, b);
  const { proposal, typeA, typeB } = e;
  const sw = selected ? 5 : 3;
  const dash = proposal ? '6 5' : undefined;
  const iA = relInfo(typeA);
  const iB = relInfo(typeB);
  const common = {
    tabIndex: onPick ? 0 : undefined,
    role: onPick ? 'button' : undefined,
    onClick: onPick,
    onKeyDown: onPick ? (ev: React.KeyboardEvent) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onPick(); } } : undefined,
    className: `${onPick ? 'cursor-pointer' : ''} transition-opacity focus:outline-none [&:hover_path]:stroke-[5] [&:focus-visible_path]:stroke-[5]`,
    opacity: dim ? 0.13 : 1,
  };
  if (typeA === typeB) {
    return (
      <g {...common} aria-label={`${nameA}と${nameB}：${iA.label}${proposal ? '（AIの案）' : ''}`}>
        <path d={`M${a[0]},${a[1]} Q${c[0]},${c[1]} ${b[0]},${b[1]}`} fill="none" stroke={iA.color} strokeWidth={sw} strokeDasharray={dash} />
        <Pill at={e.labels[0]} w={proposal ? 84 : 68} text={`${iA.label}${proposal ? '（案）' : ''}`} color={iA.color} />
      </g>
    );
  }
  const m = e.mid;
  const q1: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
  const q2: Pt = [(c[0] + b[0]) / 2, (c[1] + b[1]) / 2];
  return (
    <g {...common} aria-label={`すれ違い。${nameA}から見ると${iA.label}、${nameB}から見ると${iB.label}${proposal ? '（AIの案）' : ''}`}>
      <path d={`M${a[0]},${a[1]} Q${q1[0]},${q1[1]} ${m[0]},${m[1]}`} fill="none" stroke={iA.color} strokeWidth={sw} strokeDasharray={dash} />
      <path d={`M${m[0]},${m[1]} Q${q2[0]},${q2[1]} ${b[0]},${b[1]}`} fill="none" stroke={iB.color} strokeWidth={sw} strokeDasharray={dash} />
      <circle cx={m[0]} cy={m[1]} r={9} className="fill-white dark:fill-gray-800 stroke-gray-800 dark:stroke-gray-200" />
      <text x={m[0]} y={m[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} className="fill-gray-800 dark:fill-gray-100">≠</text>
      <Pill at={e.labels[0]} w={78} text={`${iA.label} →`} color={iA.color} />
      <Pill at={e.labels[1]} w={78} text={`← ${iB.label}`} color={iB.color} />
    </g>
  );
};

const TypeChips: React.FC<{ value: RelType | null; onPick: (t: RelType) => void; label: string }> = ({ value, onPick, label }) => (
  <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
    {REL_TYPES.map(t => (
      <button
        key={t.key}
        type="button"
        data-rel-type={t.key}
        aria-pressed={value === t.key}
        onClick={() => onPick(t.key)}
        className="px-2 py-0.5 rounded-full border text-xs"
        style={value === t.key ? { background: t.color, borderColor: t.color, color: '#fff' } : { borderColor: t.color, color: t.color }}
      >
        {t.label}
      </button>
    ))}
  </div>
);

export const RelationMap: React.FC<{ project: Project }> = ({ project }) => {
  const ops = useCastOps();
  const ai = useCastAI();
  const temp = useCastTemp(project.id);
  const sel = useStationSelection();
  const chars = project.characters;
  const pairs = useMemo(() => relPairs(project), [project]);
  // 並び順は人数とつながり方で決まる（線を足すたびに大きく動かないよう、つながりの組だけを見る）
  const linkKey = pairs.map(p => `${p.a}|${p.b}`).sort().join(',');
  const pos = useMemo(
    () => layout(chars, linkKey ? linkKey.split(',').map(k => k.split('|') as [string, string]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chars.map(c => `${c.id}:${c.castGroup ?? ''}:${c.role}`).join(','), linkKey],
  );
  const [hover, setHover] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [ghost, setGhost] = useState<{ from: string; p: Pt; over: string | null } | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [edit, setEdit] = useState<{ a: string; b: string } | null>(null);
  const [add, setAdd] = useState<{ a: string; b: string; t: RelType }>({ a: chars[0]?.id ?? '', b: chars[1]?.id ?? '', t: 'friend' });
  const nameOf = (id: string) => chars.find(c => c.id === id)?.name || '名前なし';

  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPick(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pick]);

  const svgPoint = (e: { clientX: number; clientY: number }): Pt => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    const r = m ? pt.matrixTransform(m.inverse()) : pt;
    return [r.x, r.y];
  };
  const nodeAt = (p: Pt, except: string) =>
    Object.entries(pos).find(([id, [x, y]]) => id !== except && Math.hypot(x - p[0], y - p[1]) < NODE_R + 8)?.[0] ?? null;

  const openPick = (from: string, to: string, clientX: number, clientY: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    const ex = findPair(pairs, from, to);
    const v = ex ? (ex.a === from ? { t: ex.typeA, r: ex.typeB, ca: ex.callA, cb: ex.callB } : { t: ex.typeB, r: ex.typeA, ca: ex.callB, cb: ex.callA }) : null;
    setEdit(null);
    setPick({
      from, to,
      x: box ? clientX - box.left : 40,
      y: box ? clientY - box.top : 40,
      type: v?.t ?? null,
      split: !!v && v.t !== v.r,
      reverse: v && v.t !== v.r ? v.r : null,
      callA: v?.ca ?? '',
      callB: v?.cb ?? '',
    });
  };

  const startLink = (e: React.PointerEvent, from: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = svgPoint(e);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = svgPoint(ev);
      if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < 6) return;
      moved = true;
      const over = nodeAt(p, from);
      setGhost({ from, p: over ? pos[over] : p, over });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      setGhost(null);
      if (!moved) {
        setStationSelection({ kind: 'character', id: from });
        requestCompanion({ mode: 'sel' });
        return;
      }
      const to = nodeAt(svgPoint(ev), from);
      if (to) openPick(from, to, ev.clientX, ev.clientY);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  const savePick = () => {
    if (!pick?.type) return;
    const reverse = pick.split && pick.reverse && pick.reverse !== pick.type ? pick.reverse : null;
    const ex = findPair(pairs, pick.from, pick.to);
    const input: LinkInput = { from: pick.from, to: pick.to, type: pick.type, reverse, fromCallsTo: pick.callA.trim(), toCallsFrom: pick.callB.trim() };
    const a = nameOf(pick.from);
    const b = nameOf(pick.to);
    ops.link(input, reverse
      ? `${a}からは「${relInfo(pick.type).label}」、${b}からは「${relInfo(reverse).label}」で${ex ? '付け替えました' : '結びました'}`
      : `${a}と${b}を「${relInfo(pick.type).label}」で${ex ? '付け替えました' : '結びました'}`);
    setPick(null);
  };

  const editing = edit ? findPair(pairs, edit.a, edit.b) : undefined;
  const lonely = chars.filter(c => !relCount(pairs, c.id));
  const busyRels = ai.busy('rels');
  const selectedId = sel?.kind === 'character' ? sel.id : null;
  const names = useMemo(() => Object.fromEntries(chars.map(c => [c.id, c.name || '名前なし'])), [chars]);
  const edges = useMemo(() => placeEdges([
    ...pairs.map(p => ({ key: `${p.a}|${p.b}`, a: p.a, b: p.b, typeA: p.typeA, typeB: p.typeB, proposal: false })),
    ...temp.rels.filter(r => pos[r.from] && pos[r.to]).map((r, i) => ({ key: `prop${i}`, a: r.from, b: r.to, typeA: r.type, typeB: r.reverse ?? r.type, proposal: true })),
  ], pos, names), [pairs, temp.rels, pos, names]);
  /** 選んだ人（または指している人）の線だけを濃く出す */
  const focus = ghost ? null : hover ?? selectedId;
  const focusOn = (e: EdgeItem) => !!focus && (e.a === focus || e.b === focus);

  const takeProposal = (i: number) => {
    const r = temp.rels[i];
    if (!r) return;
    ops.link(r, `${nameOf(r.from)}と${nameOf(r.to)}の関係を加えました`);
    updateCastTemp(project.id, prev => ({ ...prev, rels: prev.rels.filter((_, j) => j !== i) }));
  };
  const dropProposal = (i: number) => updateCastTemp(project.id, prev => ({ ...prev, rels: prev.rels.filter((_, j) => j !== i) }));

  if (chars.length < 2) {
    return <p className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-6 text-sm text-gray-500">人物が2人以上になると、相関図で関係を結べます。</p>;
  }

  return (
    <div className="space-y-2">
      <div ref={boxRef} className="relative rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <p className="px-3 pt-2 text-xs text-gray-500 dark:text-gray-400">人物の丸から別の人物の丸へドラッグすると、線を引いて関係を選べます。押すだけなら、その人を選びます。線を押すと下で直せます。人物を選ぶか指すと、その人の線だけが濃くなります。</p>
        <div className="overflow-x-auto">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[600px] h-auto select-none touch-none" role="img" aria-label="人物相関図">
          {edges.filter(e => !focusOn(e)).concat(edges.filter(focusOn)).map(e => (
            <Edge
              key={e.key}
              e={e}
              pos={pos}
              nameA={nameOf(e.a)}
              nameB={nameOf(e.b)}
              dim={!!focus && !focusOn(e)}
              selected={!e.proposal && !!editing && editing.a === e.a && editing.b === e.b}
              onPick={e.proposal ? undefined : () => { setPick(null); setEdit({ a: e.a, b: e.b }); }}
            />
          ))}
          {pick && <line x1={pos[pick.from][0]} y1={pos[pick.from][1]} x2={pos[pick.to][0]} y2={pos[pick.to][1]} className="stroke-gray-800 dark:stroke-gray-200" strokeWidth={3} strokeDasharray="6 5" />}
          {ghost && <line x1={pos[ghost.from][0]} y1={pos[ghost.from][1]} x2={ghost.p[0]} y2={ghost.p[1]} className="stroke-gray-800 dark:stroke-gray-200 pointer-events-none" strokeWidth={3} strokeDasharray="6 5" />}
          {chars.map(c => {
            const [x, y] = pos[c.id];
            const color = GROUPS.find(g => g.key === groupOf(c))?.color ?? '#888';
            const on = selectedId === c.id || ghost?.over === c.id;
            return (
              <g
                key={c.id}
                data-cid={c.id}
                tabIndex={0}
                role="button"
                aria-label={`${c.name || '名前なし'}（押すと選ぶ・ドラッグで線を引く）`}
                className="cursor-grab focus:outline-none"
                onPointerDown={e => startLink(e, c.id)}
                onPointerEnter={() => setHover(c.id)}
                onPointerLeave={() => setHover(h => (h === c.id ? null : h))}
                onKeyDown={e => { if (e.key === 'Enter') { setStationSelection({ kind: 'character', id: c.id }); requestCompanion({ mode: 'sel' }); } }}
              >
                <circle cx={x} cy={y} r={NODE_R} fill={color} />
                {c.image ? (
                  <>
                    <clipPath id={`cast-clip-${c.id}`}><circle cx={x} cy={y} r={NODE_R} /></clipPath>
                    <image href={c.image} x={x - NODE_R} y={y - NODE_R} width={NODE_R * 2} height={NODE_R * 2} clipPath={`url(#cast-clip-${c.id})`} preserveAspectRatio="xMidYMid slice" />
                  </>
                ) : (
                  <text x={x} y={y + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill="#fff">{(c.name || '？')[0]}</text>
                )}
                <circle cx={x} cy={y} r={NODE_R} fill="none" className={on ? 'stroke-gray-900 dark:stroke-white' : 'stroke-white dark:stroke-gray-800'} strokeWidth={on ? 4 : 3} />
                <text x={x} y={y + NODE_R + 17} textAnchor="middle" fontSize={12} paintOrder="stroke" strokeWidth={4} strokeLinejoin="round" className="fill-gray-800 dark:fill-gray-100 stroke-white dark:stroke-gray-800">{c.name || '名前なし'}</text>
              </g>
            );
          })}
        </svg>
        </div>

        {pick && (
          <div
            role="dialog"
            aria-label="関係を選ぶ"
            className="absolute z-20 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 shadow-xl space-y-2 text-xs"
            style={{ left: Math.max(4, Math.min(pick.x, (boxRef.current?.clientWidth ?? 600) - 264)), top: Math.max(4, Math.min(pick.y, (boxRef.current?.clientHeight ?? 400) - 330)) }}
          >
            <b className="block text-sm text-gray-900 dark:text-white">{nameOf(pick.from)}から見た{nameOf(pick.to)}は</b>
            {findPair(pairs, pick.from, pick.to) && <span className="block text-gray-500">今の関係があります。選ぶと付け替えます</span>}
            <TypeChips value={pick.type} label={`${nameOf(pick.from)}から見た関係`} onPick={t => setPick({ ...pick, type: t })} />
            <label className="flex items-center gap-1.5 text-gray-800 dark:text-gray-200">
              <input type="checkbox" checked={pick.split} onChange={e => setPick({ ...pick, split: e.target.checked, reverse: e.target.checked ? pick.reverse : null })} />
              {nameOf(pick.to)}から見ると、別の関係（すれ違い）
            </label>
            {pick.split && (
              <>
                <b className="block text-gray-900 dark:text-white">{nameOf(pick.to)}から見た{nameOf(pick.from)}は</b>
                <TypeChips value={pick.reverse} label={`${nameOf(pick.to)}から見た関係`} onPick={t => setPick({ ...pick, reverse: t })} />
              </>
            )}
            <label className="block text-gray-500">{nameOf(pick.from)}→{nameOf(pick.to)}の呼び方
              <input value={pick.callA} onChange={e => setPick({ ...pick, callA: e.target.value })} className={`${field} w-full mt-0.5`} placeholder="例：ロクさん" />
            </label>
            <label className="block text-gray-500">{nameOf(pick.to)}→{nameOf(pick.from)}の呼び方
              <input value={pick.callB} onChange={e => setPick({ ...pick, callB: e.target.value })} className={`${field} w-full mt-0.5`} placeholder="例：嬢ちゃん" />
            </label>
            <div className="flex gap-1.5">
              <button type="button" className={priBtn} disabled={!pick.type || (pick.split && !pick.reverse)} onClick={savePick}>{findPair(pairs, pick.from, pick.to) ? '付け替える' : '線を結ぶ'}</button>
              <button type="button" className={smallBtn} onClick={() => setPick(null)}>やめる</button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-gray-200 dark:border-gray-700 px-3 py-2 text-[11px] text-gray-500 dark:text-gray-400">
          {REL_TYPES.map(t => <span key={t.key} className="inline-flex items-center gap-1"><i className="inline-block w-3.5 h-[3px] rounded" style={{ background: t.color }} />{t.label}</span>)}
          <span>点線はAIの案</span>
          <span><b className="text-gray-800 dark:text-gray-100">≠</b> すれ違い（お互いの見え方が違う。矢印の根もとの人から見た関係）</span>
        </div>
      </div>

      {editing && <PairEditor pair={editing} nameOf={nameOf} onClose={() => setEdit(null)} />}

      {temp.rels.length > 0 && (
        <div className="rounded-xl border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2.5 space-y-1.5 text-sm">
          <b className="block text-xs text-ai-700 dark:text-ai-300">AIが出した関係の案 {temp.rels.length}件（点線）</b>
          {temp.rels.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-0 text-gray-800 dark:text-gray-200">
                {nameOf(r.from)} → {nameOf(r.to)}：<b>{relInfo(r.type).label}</b>
                {r.reverse && <>／{nameOf(r.to)}から見ると<b>{relInfo(r.reverse).label}</b></>}
                {(r.fromCallsTo || r.toCallsFrom) && <span className="text-xs text-gray-500">（呼び方「{r.fromCallsTo || '—'}」／「{r.toCallsFrom || '—'}」）</span>}
                {r.why && <span className="block text-xs text-gray-500">{r.why}</span>}
              </span>
              <button type="button" className={priBtn} onClick={() => takeProposal(i)}>加える</button>
              <button type="button" className={smallBtn} onClick={() => dropProposal(i)}>見送る</button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-xs">
        <b>関係を足す</b>
        <select aria-label="だれが" className={field} value={add.a} onChange={e => setAdd({ ...add, a: e.target.value })}>{chars.map(c => <option key={c.id} value={c.id}>{c.name || '名前なし'}</option>)}</select>
        と
        <select aria-label="だれと" className={field} value={add.b} onChange={e => setAdd({ ...add, b: e.target.value })}>{chars.map(c => <option key={c.id} value={c.id}>{c.name || '名前なし'}</option>)}</select>
        は
        <select aria-label="関係" className={field} value={add.t} onChange={e => setAdd({ ...add, t: e.target.value as RelType })}>{REL_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        <button
          type="button"
          className={smallBtn}
          onClick={() => {
            if (!add.a || !add.b || add.a === add.b) return;
            const ex = findPair(pairs, add.a, add.b);
            const v = ex ? (ex.a === add.a ? { ca: ex.callA, cb: ex.callB } : { ca: ex.callB, cb: ex.callA }) : { ca: '', cb: '' };
            ops.link({ from: add.a, to: add.b, type: add.t, reverse: null, fromCallsTo: v.ca, toCallsFrom: v.cb }, `${nameOf(add.a)}と${nameOf(add.b)}を「${relInfo(add.t).label}」で結びました`);
          }}
          disabled={!add.a || !add.b || add.a === add.b}
        >
          足す
        </button>
        <span className="flex-1" />
        <button type="button" className={smallBtn} disabled={busyRels || !lonely.length} onClick={() => void ai.proposeRels()} title="押したときに1回だけAIを使います">
          {busyRels ? <><Loader2 className="inline h-3 w-3 mr-1 animate-spin" aria-hidden="true" />考えています…</> : lonely.length ? `つながっていない${lonely.length}人の関係をAIに提案させる` : '全員がだれかとつながっています'}
        </button>
      </div>
    </div>
  );
};

const PairEditor: React.FC<{ pair: RelPair; nameOf: (id: string) => string; onClose: () => void }> = ({ pair, nameOf, onClose }) => {
  const ops = useCastOps();
  const [callA, setCallA] = useState(pair.callA);
  const [callB, setCallB] = useState(pair.callB);
  useEffect(() => { setCallA(pair.callA); setCallB(pair.callB); }, [pair.callA, pair.callB]);
  const a = nameOf(pair.a);
  const b = nameOf(pair.b);
  const save = (typeA: RelType, typeB: RelType, ca = callA, cb = callB, message?: string) =>
    ops.link({ from: pair.a, to: pair.b, type: typeA, reverse: typeB !== typeA ? typeB : null, fromCallsTo: ca.trim(), toCallsFrom: cb.trim() }, message ?? `${a}と${b}の関係を直しました`);
  const saveCalls = () => {
    if (callA === pair.callA && callB === pair.callB) return;
    save(pair.typeA, pair.typeB, callA, callB, `${a}と${b}の呼び方を直しました`);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-ai-400 bg-white dark:bg-gray-800 px-3 py-2 text-xs" role="group" aria-label={`${a}と${b}の関係`}>
      <b className="text-sm">{a} と {b}</b>
      {isSplit(pair) && <span className="text-amber-700 dark:text-amber-300">すれ違い</span>}
      {a}から見ると
      <select aria-label={`${a}から見た関係`} className={field} value={pair.typeA} onChange={e => save(e.target.value as RelType, isSplit(pair) ? pair.typeB : (e.target.value as RelType))}>
        {REL_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      {b}から見ると
      <select aria-label={`${b}から見た関係`} className={field} value={isSplit(pair) ? pair.typeB : ''} onChange={e => save(pair.typeA, (e.target.value || pair.typeA) as RelType)}>
        <option value="">同じ</option>
        {REL_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      <label className="inline-flex items-center gap-1">{a}→{b}の呼び方<input value={callA} onChange={e => setCallA(e.target.value)} onBlur={saveCalls} size={8} className={field} /></label>
      <label className="inline-flex items-center gap-1">{b}→{a}の呼び方<input value={callB} onChange={e => setCallB(e.target.value)} onBlur={saveCalls} size={8} className={field} /></label>
      <span className="flex-1" />
      <button type="button" className={smallBtn} onClick={() => { ops.unlink(pair.a, pair.b, `${a}と${b}の関係を消しました`); onClose(); }}>消す</button>
      <button type="button" className={priBtn} onClick={onClose}>閉じる</button>
    </div>
  );
};
