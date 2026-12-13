/**
 * 右の相棒パネル（選択中）で、選んだ人物を直す。
 * 名前・役割・列・画像・外見・性格・背景・口調をその場で書き換えられる（打つたびに保存）。
 * AIの案は欄の下に点線で出し、置き換える・捨てるを選ぶまで欄は変わらない。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import { ImageViewerModal } from '../steps/character/ImageViewerModal';
import type { Character } from '../../types/project/character';
import { CastField, CastGroup, FIELDS, GROUPS, chapterCount, filledFields, groupLabel, groupOf, isGuessedGroup, relInfo, relPairs, viewFrom } from './castModel';
import { dropFieldProposal, useCastTemp } from './castStore';
import { fieldTask, useCastAI } from './useCastAI';
import { useCastOps } from './useCastOps';
import { loadCharacterImage } from './castImage';
import { Avatar } from './CastAvatar';
import { clearStationSelection } from './selection';

const input = 'w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm text-gray-900 dark:text-gray-100';
const smallBtn = 'px-2 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40';
const aiBtn = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-ai-500 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-50';
const priBtn = 'px-2 py-0.5 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs';
const actionBtn = 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-left hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700';

/** 打っている間は手元に持ち、少し止まったら・離れたら保存する欄 */
const LiveField: React.FC<{ value: string; onCommit: (v: string) => void; multiline?: boolean; label: string; placeholder?: string }> = ({ value, onCommit, multiline, label, placeholder }) => {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const latest = useRef(value);
  const el = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!focused.current) { setLocal(value); latest.current = value; } }, [value]);
  useLayoutEffect(() => {
    const t = el.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.max(56, t.scrollHeight + 2)}px`;
  }, [local]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); if (latest.current !== value) commitRef.current(latest.current); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (v: string) => {
    setLocal(v);
    latest.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; commitRef.current(v); }, 700);
  };
  const blur = () => {
    focused.current = false;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (latest.current !== value) commitRef.current(latest.current);
  };
  const common = { 'aria-label': label, value: local, placeholder, onFocus: () => { focused.current = true; }, onBlur: blur };
  return multiline
    ? <textarea ref={el} {...common} onChange={e => change(e.target.value)} className={`${input} resize-none leading-relaxed`} />
    : <input {...common} onChange={e => change(e.target.value)} className={input} />;
};

export const CharacterInspector: React.FC<{
  characterId: string;
  onOpenCharacterTool: (tool: 'possessionChat' | 'characterDiary' | 'characters', characterId: string) => void;
  onAskAi: (text: string) => void;
}> = ({ characterId, onOpenCharacterTool, onAskAi }) => {
  const { currentProject } = useProject();
  const { showError } = useToast();
  const ops = useCastOps();
  const ai = useCastAI();
  const temp = useCastTemp(currentProject?.id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [viewer, setViewer] = useState(false);
  const [loading, setLoading] = useState(false);
  const c = currentProject?.characters.find(x => x.id === characterId);
  if (!currentProject || !c) return <p className="p-4 text-sm text-gray-500">この人物は見つかりません（削除された可能性があります）。</p>;

  const props = temp.fields[c.id] ?? {};
  const pairs = relPairs(currentProject);
  const mine = pairs.filter(p => p.a === c.id || p.b === c.id);
  const color = GROUPS.find(g => g.key === groupOf(c))?.color ?? '#888';
  const nameOf = (id: string) => currentProject.characters.find(x => x.id === id)?.name || '名前なし';
  const empty = FIELDS.filter(f => !(c[f.key] ?? '').trim()).map(f => f.key);
  const busyAll = ai.busy(`fields:${c.id}`);
  const busyField = (f: CastField) => ai.busy(fieldTask(c.id, f)) || busyAll;
  const n = chapterCount(currentProject, c.id);

  const setImage = async (file: File | null | undefined) => {
    if (!file) return;
    setLoading(true);
    try {
      const url = await loadCharacterImage(file);
      ops.setChar(c.id, { image: url }, `${c.name || '人物'}に画像を付けました`);
    } catch (e) {
      showError(e instanceof Error ? e.message : '画像を取り込めませんでした');
    } finally {
      setLoading(false);
    }
  };

  const take = (f: CastField) => {
    const p = props[f];
    if (!p) return;
    ops.setChar(c.id, { [f]: p.text } as Partial<Character>, `${c.name || '人物'}の${FIELDS.find(x => x.key === f)?.label}に入れました`);
    dropFieldProposal(currentProject.id, c.id, f);
  };

  return (
    <div className="p-3 space-y-3 font-['Noto_Sans_JP'] text-sm">
      <div className="flex items-end gap-2">
        <Avatar c={c} color={color} size={40} />
        <label className="flex-1 text-xs text-gray-500">名前<LiveField label="名前" value={c.name} onCommit={v => ops.editChar(c.id, { name: v })} /></label>
      </div>

      {/* 画像 */}
      <div
        tabIndex={0}
        aria-label={`${c.name || '人物'}の画像。ここへ画像を落とすか、貼り付けられます`}
        onDragOver={e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void setImage(e.dataTransfer.files[0]); }}
        onPaste={e => { const it = [...e.clipboardData.items].find(x => x.type.startsWith('image/')); if (it) { e.preventDefault(); void setImage(it.getAsFile()); } }}
        className={`flex gap-2.5 items-start rounded-lg border border-dashed p-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${over ? 'border-ai-500 bg-ai-50 dark:bg-gray-900' : 'border-gray-300 dark:border-gray-600'}`}
      >
        {c.image ? (
          <button type="button" onClick={() => setViewer(true)} className="flex-none" title="大きく見る">
            <img src={c.image} alt={`${c.name || '人物'}の画像`} className="w-20 h-20 rounded-md object-cover" />
          </button>
        ) : (
          <span className="flex-none w-20 h-20 grid place-items-center rounded-md bg-gray-50 dark:bg-gray-900 text-center text-[11px] text-gray-500">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <>画像なし<br />落とす／貼り付け</>}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={smallBtn} onClick={() => fileRef.current?.click()} disabled={loading}>{c.image ? '画像を替える' : '画像を選ぶ'}</button>
          {c.image && <button type="button" className={smallBtn} onClick={() => ops.setChar(c.id, { image: '' }, `${c.name || '人物'}の画像を外しました`)}>外す</button>}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden onChange={e => { void setImage(e.target.files?.[0]); e.target.value = ''; }} />
          {c.image && (
            <>
              <button type="button" className={aiBtn} disabled={!ai.canSendImage || busyField('appearance')} onClick={() => void ai.proposeFields(c.id, ['appearance'], { image: true })} title="押したときに1回だけAIを使います">
                {busyField('appearance') ? <><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />読み取っています…</> : '画像から外見を読み取る'}
              </button>
              <span className="basis-full text-[11px] text-gray-500">
                {ai.canSendImage ? '外見の欄の下に案として出します（欄はそのまま）。' : 'いまのAI（ローカル・サブスク枠）は画像を受け付けません。画像を送れるAPIに切り替えると使えます。'}
              </span>
            </>
          )}
        </div>
      </div>

      <label className="block text-xs text-gray-500">役割（文章）<LiveField label="役割" value={c.role} placeholder="例：主人公・見習い配達人" onCommit={v => ops.editChar(c.id, { role: v })} /></label>
      <label className="block text-xs text-gray-500">キャスト表の列{isGuessedGroup(c) && '（いまは役割から推定）'}
        <select value={groupOf(c)} onChange={e => ops.setChar(c.id, { castGroup: e.target.value as CastGroup }, `${c.name || '人物'}を「${groupLabel(e.target.value as CastGroup)}」に置きました`)} className={input}>
          {GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
        </select>
      </label>

      {FIELDS.map(f => {
        const p = props[f.key];
        const busy = busyField(f.key);
        const has = !!(c[f.key] ?? '').trim();
        return (
          <div key={f.key} className="space-y-1">
            <label className="block text-xs text-gray-500">{f.label}{f.key === 'speechStyle' ? '（一人称・語尾・台詞の見本）' : ''}
              <LiveField multiline label={f.label} value={c[f.key] ?? ''} onCommit={v => ops.editChar(c.id, { [f.key]: v } as Partial<Character>)} />
            </label>
            {busy && <p className="rounded-lg border-2 border-dashed border-ai-300 p-2 text-xs text-gray-600 dark:text-gray-300"><Loader2 className="inline h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />AIが考えています…</p>}
            {p && !busy && (
              <div className="rounded-lg border-2 border-dashed border-ai-400 bg-ai-50/60 dark:bg-gray-900/40 p-2 space-y-1.5">
                <span className="block text-[11px] font-bold text-ai-700 dark:text-ai-300">{p.note}</span>
                <p className="text-sm whitespace-pre-wrap text-gray-800 dark:text-gray-200">{p.text}</p>
                <div className="flex gap-1">
                  <button type="button" className={priBtn} onClick={() => take(f.key)}>{has ? '置き換える' : '採用'}</button>
                  <button type="button" className={smallBtn} onClick={() => dropFieldProposal(currentProject.id, c.id, f.key)}>捨てる</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={aiBtn} disabled={!empty.length || busyAll} onClick={() => void ai.proposeFields(c.id, empty, { image: false })} title="押したときに1回だけAIを使います">
          {busyAll ? <><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />考えています…</> : empty.length ? `空欄（${empty.length}）をAIに埋めてもらう` : '空欄はありません'}
        </button>
        <button type="button" className={aiBtn} disabled={busyField('speechStyle')} onClick={() => void ai.proposeFields(c.id, ['speechStyle'])}>口調の見本を作り直す</button>
      </div>
      <p className="text-[11px] text-gray-500">{filledFields(c)}/4 の欄が埋まっています。</p>

      <h3 className="pt-1 text-xs font-bold text-gray-700 dark:text-gray-200">この人と話す</h3>
      <button type="button" className={actionBtn} onClick={() => onOpenCharacterTool('possessionChat', c.id)}>話させる（憑依チャット）<span className="text-xs text-gray-500">口調を確かめる</span></button>
      <button type="button" className={actionBtn} onClick={() => onOpenCharacterTool('characterDiary', c.id)}>本音日記<span className="text-xs text-gray-500">人物の内面</span></button>

      <h3 className="pt-1 text-xs font-bold text-gray-700 dark:text-gray-200">関係（{mine.length}）</h3>
      {mine.length ? (
        <ul className="space-y-0.5 text-xs text-gray-800 dark:text-gray-200">
          {mine.map(p => {
            const v = viewFrom(p, c.id);
            return (
              <li key={`${p.a}|${p.b}`}>
                {nameOf(v.other)}：{relInfo(v.type).label}
                {v.type !== v.theirs && <span className="text-amber-700 dark:text-amber-300">（相手からは{relInfo(v.theirs).label}。すれ違い）</span>}
                {v.call && <span className="text-gray-500">（「{v.call}」と呼ぶ）</span>}
              </li>
            );
          })}
        </ul>
      ) : <p className="text-xs text-gray-500">まだありません。キャスト表の「相関」で線を引けます。</p>}

      <h3 className="pt-1 text-xs font-bold text-gray-700 dark:text-gray-200">登場する章</h3>
      <p className="text-xs text-gray-500">{n ? `${n}章（章立ての駅で確かめられます）` : 'まだどの章にも出ていません'}</p>

      <button type="button" className={actionBtn} onClick={() => onAskAi(`${c.name}について、いまの作品の中で描写が足りないところや、もっと掘り下げられるところを教えてください。`)}>この人についてAIに相談<span className="text-xs text-gray-500">AI相談へ</span></button>
      <button type="button" className={`${actionBtn} text-red-700 dark:text-red-300`} onClick={() => { ops.removeChar(c.id, c.name); clearStationSelection(); }}>この人物を消す<span className="text-xs text-gray-500">関係も一緒に・元に戻せる</span></button>

      {viewer && c.image && <ImageViewerModal isOpen onClose={() => setViewer(false)} imageUrl={c.image} characterName={c.name} />}
    </div>
  );
};
