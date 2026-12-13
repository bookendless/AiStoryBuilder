import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Loader2, Sparkles, X } from 'lucide-react';
import type { Project } from '../../types/project/project';
import type { Chapter } from '../../types/project/chapter';
import type { ChapterState } from './draftCommands';
import { REWRITE_DIRECTIONS, RewriteDirection, useBulkProgress, sendDraftCommand, resetBulkProgress } from './draftCommands';

const font = "font-['Noto_Sans_JP']";

const DOT: Record<ChapterState, string> = {
  empty: 'bg-gray-300 dark:bg-gray-600',
  draft: 'bg-emerald-500',
  confirmed: 'bg-emerald-500 ring-2 ring-offset-2 ring-emerald-500 ring-offset-white dark:ring-offset-gray-800',
};

// ---------------------------------------------------------------------------
// 章のレール
// ---------------------------------------------------------------------------

interface RailProps {
  project: Project;
  selectedId: string | null;
  states: Record<string, ChapterState>;
  onSelect: (id: string) => void;
  onBulk: () => void;
}

export const ChapterRail: React.FC<RailProps> = ({ project, selectedId, states, onSelect, onBulk }) => {
  const bulk = useBulkProgress();
  const narrative = !!project.narrativeMemory?.enabled;
  return (
    <aside className={`lg:w-44 flex-none ${font}`} aria-label="章のレール">
      <div className="lg:sticky lg:top-4 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-2">
        <p className="hidden lg:block px-2 pt-1 pb-2 text-xs font-bold text-gray-500 dark:text-gray-400">章</p>
        <ol className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible lg:max-h-[60vh] lg:overflow-y-auto">
          {project.chapters.map((c, i) => {
            const on = c.id === selectedId;
            const generating = bulk.running && bulk.current === c.id;
            return (
              <li key={c.id} className="flex-none">
                <button data-chapter-id={c.id}
                  type="button"
                  onClick={() => onSelect(c.id)}
                  aria-current={on ? 'true' : undefined}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-sm whitespace-nowrap lg:whitespace-normal ${on ? 'bg-ai-100 dark:bg-ai-900/40 font-bold text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                >
                  {generating ? (
                    <Loader2 className="h-3 w-3 flex-none animate-spin text-ai-600" aria-label="下書き中" />
                  ) : (
                    <span className={`w-2.5 h-2.5 flex-none rounded-full ${DOT[states[c.id]]}`} aria-hidden="true" />
                  )}
                  <span className="min-w-0 lg:truncate">{i + 1} {c.title || '無題'}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          onClick={onBulk}
          className="mt-2 w-full px-2 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          {bulk.running ? `一括下書き中 ${bulk.done.length}/${bulk.ids.length}` : '章をまとめて下書き'}
        </button>
        <ul className="hidden lg:grid gap-1 mt-3 pt-2 border-t border-gray-200 dark:border-gray-700 text-[11px] text-gray-500 dark:text-gray-400">
          <li className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${DOT.empty}`} />草案なし</li>
          <li className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${DOT.draft}`} />草案あり</li>
          {narrative && <li className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${DOT.confirmed}`} />物語状態を確定済み</li>}
        </ul>
      </div>
    </aside>
  );
};

// ---------------------------------------------------------------------------
// 章の台本
// ---------------------------------------------------------------------------

interface ScriptProps {
  project: Project;
  chapter: Chapter;
  index: number;
  selectedCharacterId: string | null;
  onPickCharacter: (id: string) => void;
  /** 右端に置く道具（表示設定など） */
  trailing?: React.ReactNode;
}

export const ScriptBar: React.FC<ScriptProps> = ({ project, chapter, index, selectedCharacterId, onPickCharacter, trailing }) => {
  const [open, setOpen] = useState(false);
  const cast = (chapter.characters ?? [])
    .map(idOrName => project.characters.find(c => c.id === idOrName) ?? project.characters.find(c => c.name === idOrName) ?? { id: '', name: idOrName })
    .filter(c => c.name);
  const fore = useMemo(() => {
    const list: { key: string; label: string; kind: 'plant' | 'hint' | 'payoff' | 'planned' }[] = [];
    for (const f of project.foreshadowings ?? []) {
      for (const pt of f.points) {
        if (pt.chapterId === chapter.id) list.push({ key: `${f.id}:${pt.id}`, label: f.title, kind: pt.type });
      }
      if (f.plannedPayoffChapterId === chapter.id && !f.points.some(pt => pt.chapterId === chapter.id && pt.type === 'payoff')) {
        list.push({ key: `${f.id}:planned`, label: f.title, kind: 'planned' });
      }
    }
    return list;
  }, [project.foreshadowings, chapter.id]);
  const kindLabel = { plant: '置く', hint: 'ほのめかす', payoff: '回収', planned: '回収予定' } as const;
  const kindStyle = {
    plant: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200',
    hint: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
    payoff: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
    planned: 'bg-red-50 text-red-700 border border-dashed border-red-300 dark:bg-red-950/30 dark:text-red-200',
  } as const;

  return (
    <section className={`rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-4 py-2.5 ${font}`} aria-label="章の台本">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          className="flex items-center gap-1 font-bold text-gray-900 dark:text-white"
          title="概要と計画メモを開く"
        >
          {open ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
          第{index + 1}章の台本
        </button>
        {chapter.setting?.trim() && <span className="text-gray-600 dark:text-gray-300">場所：{chapter.setting}</span>}
        {cast.length > 0 && (
          <span className="flex flex-wrap items-center gap-1 text-gray-600 dark:text-gray-300">
            登場：
            {cast.map(c => (
              c.id ? (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onPickCharacter(c.id)}
                  aria-pressed={selectedCharacterId === c.id}
                  className={`px-2 py-0.5 rounded-md text-xs ${selectedCharacterId === c.id ? 'bg-ai-700 text-white' : 'bg-ai-50 dark:bg-gray-700 text-ai-800 dark:text-ai-100 hover:bg-ai-100'}`}
                >
                  {c.name}
                </button>
              ) : (
                <span key={c.name} className="px-2 py-0.5 rounded-md text-xs bg-gray-100 dark:bg-gray-700">{c.name}</span>
              )
            ))}
          </span>
        )}
        {fore.map(f => (
          <span key={f.key} className={`px-2 py-0.5 rounded-md text-xs ${kindStyle[f.kind]}`}>
            伏線「{f.label}」を{kindLabel[f.kind]}
          </span>
        ))}
        {trailing && <span className="ml-auto">{trailing}</span>}
      </div>
      {open && (
        <dl className="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700 grid gap-1.5 text-xs text-gray-700 dark:text-gray-300">
          {[
            ['概要', chapter.summary],
            ['雰囲気', chapter.mood],
            ['重要な出来事', (chapter.keyEvents ?? []).join('／')],
            ['知識の変化', chapter.knowledge],
            ['伏線の計画メモ', chapter.foreshadowing],
          ].filter(([, v]) => v?.trim()).map(([k, v]) => (
            <div key={k} className="grid grid-cols-[6.5em_minmax(0,1fr)] gap-2">
              <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
              <dd className="m-0 whitespace-pre-wrap break-words">{v}</dd>
            </div>
          ))}
          {!chapter.summary?.trim() && <p className="text-gray-500">概要がまだありません。章立ての駅で入れると、下書きの手がかりになります。</p>}
        </dl>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------
// 章の見出し行と「AIで下書き」の確認
// ---------------------------------------------------------------------------

interface HeadProps {
  chapter: Chapter;
  index: number;
  charCount: number;
  hasText: boolean;
  busy: boolean;
  narrative: boolean;
  onGenerate: () => void;
}

export const ChapterHead: React.FC<HeadProps> = ({ chapter, index, charCount, hasText, busy, narrative, onGenerate }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement | null>(null);
  const goRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => setOpen(false), [chapter.id]);
  useEffect(() => {
    if (!open) return;
    goRef.current?.focus();
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  const explain = hasText || narrative
    ? '今の本文はそのまま残ります。案は受け取り箱に届き、比べてから置き換えるかを決められます。'
    : '本文が空なので、できた下書きはそのまま本文に入ります。気に入らなければ履歴から戻せます。';

  return (
    <div className={`flex flex-wrap items-center gap-3 px-1 ${font}`}>
      <h2 className="text-lg font-bold text-gray-900 dark:text-white font-['Noto_Serif_JP',serif]">第{index + 1}章{'\u3000'}{chapter.title || '無題'}</h2>
      <span className="text-xs text-gray-500 dark:text-gray-400">{charCount.toLocaleString()}字</span>
      <span ref={wrap} className="relative ml-auto">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          disabled={busy}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-ai-600" />}
          {busy ? 'AIが書いています…' : hasText ? 'AIで下書きし直す…' : 'AIで下書き…'}
        </button>
        {open && (
          <div role="dialog" aria-label="AIで下書き" className="absolute right-0 top-full mt-2 z-30 w-80 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl p-3 space-y-2 text-sm">
            <p className="font-bold text-gray-900 dark:text-white">{hasText ? 'この章を下書きし直す' : 'この章を下書きする'}</p>
            <p className="text-xs text-gray-600 dark:text-gray-300">台本と、前の章までの内容をもとに作ります。{explain}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-xs">やめる</button>
              <button
                ref={goRef}
                type="button"
                onClick={() => { setOpen(false); onGenerate(); }}
                className="px-3 py-1.5 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-xs font-bold"
              >
                作る
              </button>
            </div>
          </div>
        )}
      </span>
    </div>
  );
};

/** 本文が空の章で、本文の欄の上に出す入口 */
export const EmptyChapterPrompt: React.FC<{ index: number; busy: boolean; onGenerate: () => void; onSelf: () => void }> = ({ index, busy, onGenerate, onSelf }) => (
  <div className={`rounded-2xl border-2 border-dashed border-emerald-400/70 bg-white dark:bg-gray-800 p-5 text-center space-y-3 ${font}`}>
    <BookOpen className="h-8 w-8 mx-auto text-emerald-500" aria-hidden="true" />
    <p className="font-bold text-gray-900 dark:text-white">第{index + 1}章にはまだ本文がありません</p>
    <p className="text-sm text-gray-600 dark:text-gray-300">台本（概要・場所・登場人物・伏線）と、前の章までの内容をもとに下書きを作れます。</p>
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" onClick={onGenerate} disabled={busy} className="px-4 py-2 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-50">
        {busy ? 'AIが書いています…' : '台本から下書きを作る'}
      </button>
      <button type="button" onClick={onSelf} className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">自分で書きはじめる</button>
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// 章を書き終えたら
// ---------------------------------------------------------------------------

interface DoneProps {
  project: Project;
  chapter: Chapter;
  state: ChapterState;
  onConfirmState: () => void;
  onCheck: () => void;
  onDiary: (characterId: string) => void;
  onWhatIf: () => void;
}

export const DoneBand: React.FC<DoneProps> = ({ project, chapter, state, onConfirmState, onCheck, onDiary, onWhatIf }) => {
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [chapter.id]);
  const cast = (chapter.characters ?? [])
    .map(idOrName => project.characters.find(c => c.id === idOrName) ?? project.characters.find(c => c.name === idOrName))
    .filter((c): c is NonNullable<typeof c> => !!c);
  const diaryCast = cast.length ? cast : project.characters;
  const btn = 'px-3 py-1.5 rounded-lg border text-xs bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700';
  if (state === 'empty') return null;
  return (
    <section className={`rounded-2xl border border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/20 px-4 py-2.5 ${font}`} aria-label="章を書き終えたら">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b className="mr-1 text-gray-900 dark:text-white">章を書き終えたら</b>
        {project.narrativeMemory?.enabled && (
          <button type="button" onClick={onConfirmState} className={`${btn} ${state === 'confirmed' ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300' : 'border-gray-300 dark:border-gray-600'}`}>
            {state === 'confirmed' ? '物語状態は確定済み（開く）' : '物語状態を確定'}
          </button>
        )}
        <button type="button" onClick={onCheck} className={`${btn} border-gray-300 dark:border-gray-600`}>整合性を点検</button>
        {diaryCast.length > 0 && (
          <button
            type="button"
            onClick={() => (diaryCast.length === 1 ? onDiary(diaryCast[0].id) : setPicking(v => !v))}
            aria-expanded={diaryCast.length > 1 ? picking : undefined}
            className={`${btn} border-gray-300 dark:border-gray-600`}
          >
            本音日記
          </button>
        )}
        <button type="button" onClick={onWhatIf} className={`${btn} border-gray-300 dark:border-gray-600`}>次の展開に迷ったら</button>
      </div>
      {picking && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="日記を書かせる人物">
          <span className="text-gray-600 dark:text-gray-300">誰の日記？</span>
          {diaryCast.map(c => (
            <button key={c.id} type="button" onClick={() => { setPicking(false); onDiary(c.id); }} className="px-2.5 py-1 rounded-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600">
              {c.name || '名前なし'}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------
// 選んだ文の上に浮かぶボタン
// ---------------------------------------------------------------------------

interface ToolbarProps {
  /** 本文の欄を基準にした位置 */
  pos: { left: number; top: number };
  onRewrite: (direction: RewriteDirection) => void;
  onContinue: () => void;
  onProofread: () => void;
  onAsk: () => void;
  onClose: () => void;
}

export const SelectionToolbar: React.FC<ToolbarProps> = ({ pos, onRewrite, onContinue, onProofread, onAsk, onClose }) => {
  const [dirs, setDirs] = useState(false);
  const b = 'px-2.5 py-1.5 rounded-md text-xs hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white';
  return (
    <div
      role="toolbar"
      aria-label="選んだ文への操作"
      onMouseDown={e => e.preventDefault()}
      className={`absolute z-20 flex items-center gap-0.5 rounded-lg bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 shadow-xl p-1 ${font}`}
      style={{ left: pos.left, top: pos.top }}
    >
      {dirs ? (
        <>
          {REWRITE_DIRECTIONS.map(d => (
            <button key={d.id} type="button" className={b} onClick={() => { setDirs(false); onRewrite(d.id); }}>{d.label}</button>
          ))}
          <button type="button" className={b} onClick={() => setDirs(false)} aria-label="戻る">戻る</button>
        </>
      ) : (
        <>
          <button type="button" className={b} onClick={() => setDirs(true)} aria-haspopup="true">書き直す…</button>
          <button type="button" className={b} onClick={onContinue} title="章の末尾に続きを書きます">続きを書く</button>
          <button type="button" className={b} onClick={onProofread} title="この章の誤字・表記を点検します">校正</button>
          <button type="button" className={b} onClick={onAsk}>人物に聞く</button>
          <button type="button" className={b} onClick={onClose} aria-label="選択を外す"><X className="h-3.5 w-3.5" /></button>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// まとめて下書きの確認の窓
// ---------------------------------------------------------------------------

interface BulkProps {
  open: boolean;
  project: Project;
  states: Record<string, ChapterState>;
  onClose: () => void;
}

export const BulkDraftDialog: React.FC<BulkProps> = ({ open, project, states, onClose }) => {
  const bulk = useBulkProgress();
  const emptyIds = useMemo(() => project.chapters.filter(c => states[c.id] === 'empty').map(c => c.id), [project.chapters, states]);
  const [pick, setPick] = useState<Set<string>>(() => new Set(emptyIds));
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  const startEmpty = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (open && !wasOpen.current && !bulk.running) {
      if (bulk.ids.length && !bulk.running) resetBulkProgress();
      setPick(new Set(emptyIds));
    }
    wasOpen.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);
  if (!open) return null;

  const order = project.chapters.map(c => c.id);
  const list = order.filter(id => pick.has(id));
  const title = (id: string) => {
    const i = order.indexOf(id);
    return `第${i + 1}章\u3000${project.chapters[i]?.title || '無題'}`;
  };
  const narrative = !!project.narrativeMemory?.enabled;
  const overwrite = list.filter(id => states[id] !== 'empty');
  const started = bulk.ids.length > 0;
  const finished = started && !bulk.running;

  const toggle = (id: string) => setPick(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const btn = 'px-3 py-2 rounded-lg text-sm';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="bulk-title" className={`w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-gray-800 shadow-2xl p-5 space-y-3 ${font}`}>
        {!started ? (
          <>
            <h2 id="bulk-title" className="text-lg font-bold text-gray-900 dark:text-white">章をまとめて下書き</h2>
            {narrative ? (
              <>
                <p className="text-sm text-gray-700 dark:text-gray-200">
                  この作品は「物語状態」を使っています。物語状態は、前の章の出来事を確定してから次の章を書く仕組みなので、まとめて下書きはできません。
                  1章ずつ「AIで下書き」で作り、「章を書き終えたら」で物語状態を確定してから次の章へ進んでください。
                </p>
                <div className="flex justify-end"><button ref={firstRef} type="button" onClick={onClose} className={`${btn} bg-ai-700 text-white`}>閉じる</button></div>
              </>
            ) : (
              <>
                <p className="text-sm text-gray-700 dark:text-gray-200">
                  選んだ章を<b>前から順に1章ずつ</b>作ります。各章は台本と、その前の章までの本文をもとに書きます。
                  <b>本文がまだない章</b>は、できた下書きがそのまま本文に入るので、次の章はそれを踏まえて書かれます（履歴から戻せます）。
                  <b>本文がある章</b>は今の本文を残し、案を受け取り箱に置きます。
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['草案のない章だけ', () => setPick(new Set(emptyIds))],
                    ['すべて', () => setPick(new Set(order))],
                    ['選択をすべて外す', () => setPick(new Set())],
                  ].map(([label, fn]) => (
                    <button key={label as string} type="button" onClick={fn as () => void} className="px-2.5 py-1 rounded-full border border-gray-300 dark:border-gray-600 text-xs">{label as string}</button>
                  ))}
                </div>
                <ol className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
                  {project.chapters.map(c => (
                    <li key={c.id}>
                      <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={pick.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4 rounded text-emerald-600" />
                        <span className="flex-1 min-w-0 truncate text-gray-900 dark:text-gray-100">{title(c.id)}</span>
                        <span className={`text-[11px] ${states[c.id] === 'empty' ? 'text-gray-500' : 'text-amber-700 dark:text-amber-300'}`}>
                          {states[c.id] === 'empty' ? '草案なし' : '草案あり：今の本文は残ります'}
                        </span>
                      </label>
                    </li>
                  ))}
                </ol>
                {overwrite.length > 0 && (
                  <p className="text-xs text-gray-600 dark:text-gray-300">
                    {overwrite.map(id => `第${order.indexOf(id) + 1}章`).join('・')}はすでに本文があります。作った案は受け取り箱に届き、比べてから置き換えるかを決められます。
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {list.length ? `${list.length}章ぶん、AIを${list.length}回呼びます。途中で止めても、できた章はそのまま残ります。` : '章を1つ以上選んでください。'}
                </p>
                <div className="flex justify-end gap-2">
                  <button ref={firstRef} type="button" onClick={onClose} className={`${btn} border border-gray-300 dark:border-gray-600`}>やめる</button>
                  <button
                    type="button"
                    disabled={!list.length}
                    onClick={() => { startEmpty.current = new Set(list.filter(id => states[id] === 'empty')); sendDraftCommand({ action: 'bulk', chapterIds: list }); }}
                    className={`${btn} bg-ai-700 hover:bg-ai-800 text-white font-bold disabled:opacity-50`}
                  >
                    {list.length}章を作る
                  </button>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <h2 id="bulk-title" className="text-lg font-bold text-gray-900 dark:text-white">
              {!finished
                ? '章をまとめて下書き中'
                : bulk.error
                  ? '途中で止まりました'
                  : bulk.done.length < bulk.ids.length
                    ? `${bulk.done.length}章まで作って止めました`
                    : `${bulk.done.length}章の下書きができました`}
            </h2>
            <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden" aria-hidden="true">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(bulk.done.length / bulk.ids.length) * 100}%` }} />
            </div>
            <ol className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
              {bulk.ids.map(id => {
                const done = bulk.done.includes(id);
                const now = bulk.current === id;
                return (
                  <li key={id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="w-4 flex-none text-center">{done ? '✓' : now ? <Loader2 className="h-4 w-4 animate-spin text-ai-600" /> : '・'}</span>
                    <span className="flex-1 min-w-0 truncate">{title(id)}</span>
                    <span className="text-[11px] text-gray-500">
                      {done ? (startEmpty.current.has(id) ? '本文に入りました' : '受け取り箱へ') : now ? (bulk.stopping ? 'この章で止めます' : '作っています') : finished ? '作っていません' : '待っています'}
                    </span>
                  </li>
                );
              })}
            </ol>
            {bulk.error && <p className="text-sm text-red-600 dark:text-red-400">{bulk.error}</p>}
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {finished ? '本文がある章の案は受け取り箱（右の「次」）にあります。' : '閉じても裏で続きます。章のレールの下のボタンで進み具合が分かります。'}
            </p>
            <div className="flex justify-end gap-2">
              {finished ? (
                <button ref={firstRef} type="button" onClick={() => { resetBulkProgress(); onClose(); }} className={`${btn} bg-ai-700 text-white`}>閉じる</button>
              ) : (
                <>
                  <button type="button" disabled={bulk.stopping} onClick={() => sendDraftCommand({ action: 'bulkStop' })} className={`${btn} border border-gray-300 dark:border-gray-600 disabled:opacity-50`}>
                    {bulk.stopping ? '止めています…' : 'この章で止める'}
                  </button>
                  <button ref={firstRef} type="button" onClick={onClose} className={`${btn} bg-ai-700 text-white`}>閉じて裏で続ける</button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
