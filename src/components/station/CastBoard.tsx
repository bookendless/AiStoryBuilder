/**
 * 新UIのキャラクターの駅：キャスト表。
 * - 物語上の役割の列（主人公／味方・導き手／対立／脇役）に人物のカードを並べ、ドラッグで列を移す
 * - 空いている役まわり（導き手・ライバル・相棒）は点線のカードで知らせ、AIに候補を3人出させられる
 * - 「相関」で関係を線で結び、「声の聞き比べ」で全員の口調を1回のAIで比べる
 * 人物の中身は右の相棒パネル（選択中）で直す。AIの案はどれも点線で出し、採用したときだけ変わる。
 */
import React, { useState } from 'react';
import { Loader2, Plus, Sparkles, Users } from 'lucide-react';
import type { Step } from '../../App';
import type { Project } from '../../types/project/project';
import type { Character } from '../../types/project/character';
import { useProject } from '../../contexts/useProject';
import {
  CandidateChar,
  CastGroup,
  FIELDS,
  GROUPS,
  SLOTS,
  SlotKey,
  chapterCount,
  filledFields,
  groupLabel,
  groupOf,
  guessGroup,
  isGuessedGroup,
  openSlots,
  relCount,
  relPairs,
  voiceLine,
} from './castModel';
import { updateCastTemp, useCastTemp } from './castStore';
import { useCastAI } from './useCastAI';
import { useCastOps } from './useCastOps';
import { RelationMap } from './RelationMap';
import { Avatar } from './CastAvatar';
import { gateChecks, requestOpenTool, GateCheck } from './stationModel';
import { requestCompanion, setStationSelection, useStationSelection } from './selection';

type View = 'cast' | 'rel' | 'voice';
const VIEW_KEY = 'cast-view';
const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const priBtn = 'px-2 py-0.5 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-[11px] disabled:opacity-50';
const toolBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60';

const VOICE_QUESTIONS = ['朝ごはん、何食べた？', '大事な約束を破られたら？', '一番怖いものは？', '主人公をひと言で言うと？'];

interface CastBoardProps {
  onNavigateToStep?: (step: Step) => void;
}

export const CastBoard: React.FC<CastBoardProps> = ({ onNavigateToStep }) => {
  const { currentProject } = useProject();
  const project = currentProject as Project;
  const ops = useCastOps();
  const ai = useCastAI();
  const temp = useCastTemp(project.id);
  const sel = useStationSelection();
  const [view, setViewState] = useState<View>(() => {
    try { const v = localStorage.getItem(VIEW_KEY); return v === 'rel' || v === 'voice' ? v : 'cast'; } catch { return 'cast'; }
  });
  const [drag, setDrag] = useState<{ id: string; over: CastGroup | null } | null>(null);
  const [question, setQuestion] = useState(temp.voice?.question ?? VOICE_QUESTIONS[0]);

  const setView = (v: View) => {
    setViewState(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* 保存できなくても切り替える */ }
  };

  const chars = project.characters;
  const pairs = relPairs(project);
  const slots = openSlots(project);
  const lead = chars.find(c => groupOf(c) === 'lead');
  const colorOf = (c: Character) => GROUPS.find(g => g.key === groupOf(c))?.color ?? '#888';
  const selectChar = (id: string) => {
    setStationSelection({ kind: 'character', id });
    requestCompanion({ mode: 'sel' });
  };

  const addChar = (group: CastGroup) => {
    const id = ops.addChar({ name: '新しい人物', castGroup: group }, `「${groupLabel(group)}」に人物を足しました`);
    selectChar(id);
  };

  /** 候補から人物を加える。加えた人だけ候補から外し、残りはそのまま残す（何人でも選べる）。group が null なら一人ずつの列に置く */
  const takeCandidates = (key: string, picked: CandidateChar[], group: CastGroup | null) => {
    if (!picked.length) return;
    const colOf = (c: CandidateChar) => group ?? c.group ?? guessGroup(c.role);
    const msg = picked.length === 1
      ? `${picked[0].name}を「${groupLabel(colOf(picked[0]))}」に加えました`
      : group ? `${picked.length}人を「${groupLabel(group)}」に加えました` : `${picked.length}人を加えました`;
    const ids = ops.addChars(picked.map(c => ({
      name: c.name, role: c.role, appearance: c.appearance, personality: c.personality, background: c.background,
      speechStyle: c.speechStyle || undefined, castGroup: colOf(c),
    })), msg);
    updateCastTemp(project.id, prev => {
      const list = (prev.cands[key] ?? []).filter(x => !picked.includes(x));
      const cands = { ...prev.cands };
      if (list.length) cands[key] = list; else delete cands[key];
      return { ...prev, cands };
    });
    if (ids.length === 1) selectChar(ids[0]);
  };
  const dropCandidate = (key: string, i: number) => updateCastTemp(project.id, prev => {
    const list = (prev.cands[key] ?? []).filter((_, j) => j !== i);
    const cands = { ...prev.cands };
    if (list.length) cands[key] = list; else delete cands[key];
    return { ...prev, cands };
  });

  // ---- ドラッグで列を移す ----
  const onDrop = (e: React.DragEvent, group: CastGroup) => {
    e.preventDefault();
    const id = drag?.id ?? e.dataTransfer.getData('text/plain');
    setDrag(null);
    const c = chars.find(x => x.id === id);
    if (!c) return;
    const col = e.currentTarget as HTMLElement;
    const cards = [...col.querySelectorAll<HTMLElement>('[data-card]')].filter(el => el.dataset.card !== id);
    const before = cards.find(el => e.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2)?.dataset.card ?? null;
    ops.placeChar(id, group, before, groupOf(c) === group ? `${c.name || '人物'}の並びを変えました` : `${c.name || '人物'}を「${groupLabel(group)}」に置きました`);
  };

  // ---- 点検 ----
  type Check = GateCheck & { action?: { label: string; run: () => void } };
  const checks: Check[] = gateChecks('character', project).map(c => {
    if (c.status === 'ok') return c;
    if (/まだいない/.test(c.text)) return { ...c, action: { label: '主人公を足す', run: () => addChar('lead') } };
    if (c.tool) return { ...c, action: { label: '相関を開く', run: () => setView('rel') } };
    return c;
  });
  if (chars.length) {
    checks.unshift(lead ? { status: 'ok', text: `主人公：${lead.name || '名前なし'}` } : { status: 'todo', text: '主人公の列にだれもいない', action: { label: 'キャスト表で置く', run: () => setView('cast') } });
    const noVoice = chars.filter(c => !(c.speechStyle ?? '').trim());
    checks.push(noVoice.length
      ? { status: 'todo', text: `口調の見本がない：${noVoice.slice(0, 4).map(c => c.name || '名前なし').join('、')}${noVoice.length > 4 ? ` ほか${noVoice.length - 4}人` : ''}`, action: { label: `${noVoice[0].name || 'この人'}の口調を作ってもらう`, run: () => void ai.proposeFields(noVoice[0].id, ['speechStyle']).then(() => selectChar(noVoice[0].id)) } }
      : { status: 'ok', text: '全員に口調の見本がある' });
    if (slots.length) checks.push({ status: 'optional', text: `任意：空いている役まわり（${slots.map(s => s.label).join('・')}）`, action: { label: 'キャスト表で見る', run: () => setView('cast') } });
    const lonely = chars.filter(c => !relCount(pairs, c.id));
    if (chars.length >= 2 && lonely.length && pairs.length) checks.push({ status: 'optional', text: `任意：相関図でだれともつながっていない人物（${lonely.slice(0, 4).map(c => c.name || '名前なし').join('、')}）`, action: { label: '相関を開く', run: () => setView('rel') } });
  }
  const okN = checks.filter(c => c.status === 'ok').length;
  const needN = checks.filter(c => c.status !== 'optional').length;

  const plot = project.plot;
  const imageCount = project.imageBoard?.length ?? 0;

  // ---- カード ----
  const card = (c: Character) => {
    const on = sel?.kind === 'character' && sel.id === c.id;
    const line = voiceLine(c);
    const n = filledFields(c);
    return (
      <div
        key={c.id}
        data-card={c.id}
        draggable
        onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.id); setDrag({ id: c.id, over: null }); }}
        onDragEnd={() => setDrag(null)}
        onClick={() => selectChar(c.id)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectChar(c.id); } }}
        tabIndex={0}
        role="button"
        aria-label={`${c.name || '名前なし'}（${c.role || '役割未設定'}）`}
        style={{ display: 'block' }}
        className={`rounded-xl border bg-white dark:bg-gray-800 p-2.5 space-y-1.5 cursor-grab focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${on ? 'border-ai-500 ring-2 ring-ai-500' : 'border-gray-200 dark:border-gray-700 hover:border-gray-400'} ${drag?.id === c.id ? 'opacity-40' : ''}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Avatar c={c} color={colorOf(c)} />
          <div className="min-w-0">
            <b className="block truncate text-sm text-gray-900 dark:text-white">{c.name || '名前なし'}</b>
            <span className="block truncate text-[11px] text-gray-500 dark:text-gray-400">
              {c.role || '役割未設定'}
              {isGuessedGroup(c) && <span title="役割の文字から推定した列です。ドラッグか右の欄で決められます"> ・推定</span>}
            </span>
          </div>
        </div>
        {line
          ? <p className="border-l-2 pl-2 text-xs font-['Noto_Serif_JP'] text-gray-800 dark:text-gray-200 line-clamp-2" style={{ borderColor: colorOf(c) }}>{line}</p>
          : <p className="border-l-2 border-dashed border-amber-500 pl-2 text-[11px] text-gray-500">口調の見本がまだありません</p>}
        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-gray-500 dark:text-gray-400">
          <span className="inline-flex gap-0.5" title={FIELDS.map(f => `${f.label}${(c[f.key] ?? '').trim() ? '✓' : '—'}`).join(' ')}>
            {FIELDS.map(f => <i key={f.key} className={`inline-block w-1.5 h-1.5 rounded-full ${(c[f.key] ?? '').trim() ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`} />)}
          </span>
          <span>{n}/4</span>
          <span>・章 {chapterCount(project, c.id)}</span>
          <span>・関係 {relCount(pairs, c.id)}</span>
        </div>
      </div>
    );
  };

  const candidates = (key: string, group: CastGroup | null) => {
    const list = temp.cands[key];
    if (!list) return null;
    return (
      <div className="rounded-xl border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-2">
        <div className="flex items-center gap-2">
          <b className="flex-1 text-[11px] text-ai-700 dark:text-ai-300">{group ? 'AIの候補' : 'AIがまとめて作った人物'} {list.length}人（加えた人だけ入ります。何人でも選べます{group ? '' : '。列は役割から推定し、あとでドラッグで移せます'}）</b>
          {list.length > 1 && <button type="button" className={smallBtn} onClick={() => takeCandidates(key, list, group)}>全員加える</button>}
          {!group && <button type="button" className={smallBtn} onClick={() => updateCastTemp(project.id, prev => { const cands = { ...prev.cands }; delete cands[key]; return { ...prev, cands }; })}>全員見送る</button>}
        </div>
        <div className={group ? 'space-y-2' : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2'}>
        {list.map((c, i) => (
          <div key={`${c.name}${i}`} className="rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-2 space-y-1 text-xs">
            <b className="text-sm text-gray-900 dark:text-white">{c.name}</b><span className="ml-2 text-gray-500">{c.role}</span>
            {!group && <span className="ml-2 inline-block whitespace-nowrap rounded px-1 text-[10px] text-white" style={{ background: GROUPS.find(g => g.key === (c.group ?? guessGroup(c.role)))?.color }}>{groupLabel(c.group ?? guessGroup(c.role))}の列へ</span>}
            {!group && c.appearance && <p className="text-gray-600 dark:text-gray-400">{c.appearance}</p>}
            {c.personality && <p className="text-gray-700 dark:text-gray-300">{c.personality}</p>}
            {c.speechStyle && <p className="font-['Noto_Serif_JP'] text-gray-800 dark:text-gray-200">{voiceLine({ speechStyle: c.speechStyle } as Character)}</p>}
            {c.reason && <p className="text-gray-500">{c.reason}</p>}
            <div className="flex gap-1">
              <button type="button" className={priBtn} onClick={() => takeCandidates(key, [c], group)}>加える</button>
              <button type="button" className={smallBtn} onClick={() => dropCandidate(key, i)}>見送る</button>
            </div>
          </div>
        ))}
        </div>
      </div>
    );
  };

  const slotCard = (key: SlotKey) => {
    const s = SLOTS.find(x => x.key === key)!;
    const ck = `slot:${key}`;
    const busy = ai.busy(ck);
    return (
      <div key={ck} className="space-y-1.5">
        <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-2.5 space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
          <b className="block text-sm text-gray-800 dark:text-gray-100">{s.label}が空いています</b>
          <span className="block">{lead?.name ? s.hint.replace('主人公', lead.name) : s.hint}</span>
          {!temp.cands[ck] && (
            <button type="button" disabled={busy} onClick={() => void ai.suggest({ slot: key })} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-ai-500 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-60" title="押したときに1回だけAIを使います">
              {busy ? <><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />考えています…</> : 'AIに3人提案させる'}
            </button>
          )}
        </div>
        {candidates(ck, s.group)}
      </div>
    );
  };

  // ---- 声の聞き比べ ----
  const voice = temp.voice;
  const busyVoice = ai.busy('voice');
  const addVoiceLine = (c: Character, line: string) => {
    const cur = (c.speechStyle ?? '').trim();
    ops.setChar(c.id, { speechStyle: cur ? `${cur}\n${line}` : line }, `${c.name || '人物'}の口調の欄に足しました`);
  };

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg text-white" style={{ background: '#e0467c' }}><Users className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">キャラクター</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">物語の役割ごとに、人物と声をそろえる</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {chars.length}人・点検 {okN}/{needN}
          <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full" style={{ width: `${needN ? (okN / needN) * 100 : 0}%`, background: '#e0467c' }} />
          </span>
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" className={`${chip} ${chipOff} max-w-[20rem] truncate`} onClick={() => onNavigateToStep?.('plot1')}>主人公の目標：{plot?.protagonistGoal?.trim() || '未設定'}</button>
        <button type="button" className={`${chip} ${chipOff} max-w-[20rem] truncate`} onClick={() => onNavigateToStep?.('plot1')}>障害：{plot?.mainObstacle?.trim() || '未設定'}</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestOpenTool('imageBoard')}>イメージボード {imageCount}枚</button>
      </div>

      {/* 表示と道具 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden" role="tablist" aria-label="表示">
          {([['cast', 'キャスト表'], ['rel', '相関'], ['voice', '声の聞き比べ']] as [View, string][]).map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-3.5 py-1.5 text-sm ${view === v ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{l}</button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" className={toolBtn} onClick={() => addChar(lead ? 'side' : 'lead')}><Plus className="h-4 w-4" aria-hidden="true" />人物を足す</button>
        <button type="button" className={toolBtn} disabled={ai.busy('bulk')} onClick={() => { setView('cast'); void ai.bulkCreate(); }} title="作品の情報から、主人公を含めた主要な人物をまとめて作ります。押したときに1回だけAIを使います">
          {ai.busy('bulk') ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}主要な人物をまとめて作る
        </button>
        <button type="button" className={toolBtn} disabled={ai.busy('group:side')} onClick={() => { setView('cast'); void ai.suggest({ group: 'side' }); }} title="押したときに1回だけAIを使います">
          {ai.busy('group:side') ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}足りない人物をAIに提案させる
        </button>
      </div>

      {view === 'cast' && !chars.length && !temp.cands.bulk && (
        <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-4 text-sm text-gray-600 dark:text-gray-300 space-y-2">
          <b className="block text-gray-900 dark:text-white">まだ人物がいません</b>
          <span className="block">物語の種やあらすじから、主人公を含めた主要な人物をまとめて作れます。作った人は候補として出るので、加えたい人だけ選べます。</span>
          <button type="button" disabled={ai.busy('bulk')} onClick={() => void ai.bulkCreate()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60" title="押したときに1回だけAIを使います">
            {ai.busy('bulk') ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {ai.busy('bulk') ? '作っています…' : '主要な人物をまとめて作る'}
          </button>
        </div>
      )}

      {view === 'cast' && temp.cands.bulk && (
        <section aria-label="まとめて作った人物">
          {candidates('bulk', null)}
        </section>
      )}

      {view === 'cast' && (
        <section aria-label="キャスト表" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 items-start">
          {GROUPS.map(g => {
            const list = chars.filter(c => groupOf(c) === g.key);
            const over = drag?.over === g.key;
            return (
              <div
                key={g.key}
                aria-label={`${g.label}の列`}
                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (drag && drag.over !== g.key) setDrag({ ...drag, over: g.key }); }}
                onDragLeave={e => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDrag(d => (d ? { ...d, over: null } : d)); }}
                onDrop={e => onDrop(e, g.key)}
                className={`rounded-xl border-t-4 border bg-gray-50/70 dark:bg-gray-900/40 p-2 space-y-2 min-h-[8rem] ${over ? 'ring-2 ring-ai-500' : 'border-gray-200 dark:border-gray-700'}`}
                style={{ borderTopColor: g.color }}
              >
                <div className="flex items-baseline gap-2 px-1">
                  <b className="text-[15px] font-['Noto_Serif_JP']" style={{ color: g.color }}>{g.label}</b>
                  <span className="text-[11px] text-gray-500">{g.desc}・{list.length}人</span>
                </div>
                {list.map(card)}
                {slots.filter(s => s.group === g.key).map(s => slotCard(s.key))}
                {g.key === 'side' && candidates('group:side', 'side')}
                <button type="button" onClick={() => addChar(g.key)} className="w-full px-2.5 py-1 rounded-md border border-dashed border-gray-300 dark:border-gray-600 text-[11px] text-gray-500 hover:bg-white dark:hover:bg-gray-800">＋ この列に足す</button>
              </div>
            );
          })}
        </section>
      )}

      {view === 'rel' && <RelationMap project={project} />}

      {view === 'voice' && (
        <section aria-label="声の聞き比べ" className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
            <span className="text-xs text-gray-500">全員に同じことを聞く</span>
            {VOICE_QUESTIONS.map(q => (
              <button key={q} type="button" aria-pressed={question === q} onClick={() => setQuestion(q)} className={`${chip} ${question === q ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900' : chipOff}`}>{q}</button>
            ))}
            <input value={question} onChange={e => setQuestion(e.target.value)} aria-label="問いかけ" className="flex-1 min-w-[12rem] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm" />
            <button type="button" disabled={busyVoice || chars.length < 2 || !question.trim()} onClick={() => void ai.compareVoices(question)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-60" title={`押したときに1回だけAIを使います（${chars.length}人ぶんをまとめて）`}>
              {busyVoice ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
              {busyVoice ? '聞いています…' : '聞き比べる'}
            </button>
          </div>
          {chars.length < 2 && <p className="text-sm text-gray-500">人物が2人以上になると聞き比べられます。</p>}
          {voice && <p className="text-xs text-gray-500">「{voice.question}」への答え。口調の欄は変えていません。気に入った台詞だけ「口調の欄に足す」で残せます。</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {chars.map(c => {
              const a = voice?.answers.find(x => x.id === c.id);
              return (
                <div key={c.id} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 space-y-1.5">
                  <button type="button" onClick={() => selectChar(c.id)} className="flex items-center gap-2 text-left">
                    <Avatar c={c} color={colorOf(c)} />
                    <span><b className="block text-sm text-gray-900 dark:text-white">{c.name || '名前なし'}</b><span className="block text-[11px] text-gray-500">今の口調：{voiceLine(c) || 'まだありません'}</span></span>
                  </button>
                  {a ? (
                    <>
                      <p className="rounded-lg border-2 border-dashed border-ai-300 px-2 py-1.5 font-['Noto_Serif_JP'] text-sm text-gray-900 dark:text-gray-100">{a.line}</p>
                      {a.note && <p className="text-[11px] text-amber-700 dark:text-amber-300">△ {a.note}</p>}
                      <button type="button" className={smallBtn} onClick={() => addVoiceLine(c, a.line)}>口調の欄に足す</button>
                    </>
                  ) : busyVoice ? <p className="text-xs text-gray-500">…</p> : null}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 出口の点検 */}
      <section aria-label="出口の点検" className="rounded-xl border border-sky-400 bg-sky-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">出口の点検（構成へ進む前に）</h2>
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
          <button type="button" onClick={() => onNavigateToStep?.('plot2')} className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold">構成の駅へ →</button>
        </div>
      </section>
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const CastStation: React.FC<CastBoardProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <CastBoard key={currentProject.id} {...props} /> : null;
};

