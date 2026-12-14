import React from 'react';
import { ChevronLeft, ChevronRight, Inbox, MessageCircle, UserRound, X } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { usePendingResult } from '../../contexts/usePendingResult';
import type { Station } from './stationModel';
import { ChapterInspector } from './ChapterInspector';
import { PlotStageInspector } from './PlotStageInspector';
import { SynopsisParaInspector } from './SynopsisParaInspector';
import { CharacterInspector } from './CharacterInspector';
import { SeedFieldInspector } from './SeedFieldInspector';
import { isSeedKey } from './seedModel';
import { FindingInspector, ReviewChapterInspector } from './ReviewInspector';
import { ExportChapterInspector } from './ExportInspector';
import { COMPANION_LABELS, describeSelection, useProjectPending } from './companionModel';
import {
  CompanionMode,
  clearStationSelection,
  requestTextAction,
  useStationSelection,
} from './selection';

// ---------------------------------------------------------------------------
// 縦のボタン列
// ---------------------------------------------------------------------------

const MODES: { mode: CompanionMode; short: string; label: string }[] = [
  { mode: 'next', short: '次', label: '次の一手' },
  { mode: 'sel', short: '選', label: '選択中' },
  { mode: 'ai', short: 'AI', label: 'AI相談' },
  { mode: 'memo', short: 'メ', label: 'メモ' },
];

interface RailProps {
  mode: CompanionMode;
  open: boolean;
  /** 次の一手 に付ける数（付箋＋受け取り箱） */
  nextCount: number;
  onPick: (mode: CompanionMode) => void;
  onToggle: () => void;
}

/** 右端の細いボタン列。パネルを畳んでも残る */
export const CompanionRail: React.FC<RailProps> = ({ mode, open, nextCount, onPick, onToggle }) => {
  const selection = useStationSelection();
  return (
    <nav
      className="w-12 flex-none flex flex-col items-center gap-2 py-3 border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 font-['Noto_Sans_JP']"
      aria-label="相棒パネルの切り替え"
    >
      {MODES.map(m => {
        const on = open && m.mode === mode;
        return (
          <button
            key={m.mode}
            type="button"
            onClick={() => onPick(m.mode)}
            title={m.label}
            aria-label={m.label}
            aria-pressed={on}
            className={`relative w-9 h-9 rounded-lg border text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${on
              ? 'bg-ai-700 border-ai-700 text-white'
              : 'border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
          >
            {m.short}
            {m.mode === 'next' && nextCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 rounded-full bg-red-600 text-white text-[10px] leading-4 px-1" aria-label={`${nextCount}件`}>
                {nextCount}
              </span>
            )}
            {m.mode === 'sel' && selection && (
              <span className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full ${on ? 'bg-white' : 'bg-ai-500'}`} aria-label="選択あり" />
            )}
          </button>
        );
      })}
      <button
        type="button"
        onClick={onToggle}
        className="mt-auto w-9 h-9 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500"
        aria-label={open ? 'パネルを畳む' : 'パネルを開く'}
        title={open ? 'パネルを畳む' : 'パネルを開く'}
      >
        {open ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
    </nav>
  );
};

// ---------------------------------------------------------------------------
// 選択中の帯（どの表示でも上に出す）
// ---------------------------------------------------------------------------

export const SelectionBar: React.FC<{ station: Station | null }> = ({ station }) => {
  const { currentProject } = useProject();
  const sel = useStationSelection();
  if (!sel) {
    return (
      <div className="px-3 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
        何も選んでいません{station ? `（${station.label}の駅）` : ''}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 px-3 py-2 border-b border-ai-200 dark:border-ai-900 bg-ai-50 dark:bg-ai-900/40 text-sm font-['Noto_Sans_JP']" role="status">
      <b className="flex-none text-ai-700 dark:text-ai-300 text-xs">選択中</b>
      <span className="flex-1 min-w-0 truncate text-gray-800 dark:text-gray-100">{describeSelection(sel, currentProject)}</span>
      <button
        type="button"
        onClick={clearStationSelection}
        className="flex-none flex items-center gap-1 px-2 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-100 dark:hover:bg-gray-700"
        title="選択を外す（Esc）"
      >
        <X className="h-3 w-3" aria-hidden="true" />
        選択を外す
      </button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 選択中 の表示
// ---------------------------------------------------------------------------

interface InspectorProps {
  station: Station | null;
  onOpenCharacterTool: (tool: 'possessionChat' | 'characterDiary' | 'characters', characterId: string) => void;
  onAskAi: (text: string) => void;
}

const row = (label: string, value?: string) =>
  value?.trim() ? (
    <div className="grid grid-cols-[4.5em_minmax(0,1fr)] gap-2">
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="m-0 whitespace-pre-wrap break-words line-clamp-4">{value}</dd>
    </div>
  ) : null;

const actionBtn =
  "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-left hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500";

export const SelectionInspector: React.FC<InspectorProps> = ({ station, onOpenCharacterTool, onAskAi }) => {
  const { currentProject } = useProject();
  const sel = useStationSelection();

  if (sel?.kind === 'character' && station?.key === 'character') {
    return <CharacterInspector key={sel.id} characterId={sel.id} onOpenCharacterTool={onOpenCharacterTool} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'character') {
    const c = currentProject?.characters.find(x => x.id === sel.id);
    if (!c) return <p className="p-4 text-sm text-gray-500">この人物は見つかりません（削除された可能性があります）。</p>;
    return (
      <div className="p-3 space-y-3 font-['Noto_Sans_JP']">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
          <div className="flex items-center gap-2">
            {c.image ? (
              <img src={c.image} alt="" className="w-9 h-9 rounded-full object-cover" />
            ) : (
              <UserRound className="w-9 h-9 p-1.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="font-bold text-gray-900 dark:text-white truncate">{c.name || '名前なし'}</p>
              {c.role && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{c.role}</p>}
            </div>
          </div>
          <dl className="mt-2 space-y-1 text-xs text-gray-800 dark:text-gray-200">
            {row('口調', c.speechStyle)}
            {row('性格', c.personality)}
            {row('背景', c.background)}
          </dl>
        </div>
        <button type="button" className={actionBtn} onClick={() => onOpenCharacterTool('possessionChat', c.id)}>
          憑依チャットで話す<span className="text-xs text-gray-500">人物として答える</span>
        </button>
        <button type="button" className={actionBtn} onClick={() => onOpenCharacterTool('characterDiary', c.id)}>
          本音日記<span className="text-xs text-gray-500">人物の内面</span>
        </button>
        <button type="button" className={actionBtn} onClick={() => onOpenCharacterTool('characters', c.id)}>
          資料棚に出す<span className="text-xs text-gray-500">左に並べる</span>
        </button>
        <button type="button" className={actionBtn} onClick={() => onAskAi(`${c.name}について、いまの作品の中で描写が足りないところや、もっと掘り下げられるところを教えてください。`)}>
          AIに相談する<span className="text-xs text-gray-500">この人物について</span>
        </button>
      </div>
    );
  }

  if (sel?.kind === 'finding') {
    return <FindingInspector key={sel.id} id={sel.id} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'chapter' && station?.key === 'export') {
    return <ExportChapterInspector key={sel.id} chapterId={sel.id} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'chapter' && station?.key === 'review') {
    return <ReviewChapterInspector key={sel.id} chapterId={sel.id} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'chapter') {
    return <ChapterInspector chapterId={sel.id} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'stage') {
    return <PlotStageInspector stageKey={sel.key} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'paragraph') {
    return <SynopsisParaInspector index={sel.index} onAskAi={onAskAi} />;
  }

  if (sel?.kind === 'seedField') {
    return isSeedKey(sel.key) ? <SeedFieldInspector fieldKey={sel.key} onAskAi={onAskAi} /> : null;
  }

  if (sel?.kind === 'text') {
    return (
      <div className="p-3 space-y-3 font-['Noto_Sans_JP']">
        <p className="rounded-lg bg-gray-50 dark:bg-gray-900/50 p-2 text-xs text-gray-700 dark:text-gray-300 whitespace-pre-wrap line-clamp-6">
          {sel.text}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{sel.text.length}字を選んでいます</p>
        <button type="button" className={actionBtn} onClick={() => requestTextAction('rewrite')}>
          書き直す<span className="text-xs text-gray-500">案は受け取り箱へ</span>
        </button>
        <button type="button" className={actionBtn} onClick={() => requestTextAction('proofread')}>
          校正<span className="text-xs text-gray-500">誤字・表記</span>
        </button>
        <button type="button" className={actionBtn} onClick={() => requestTextAction('ask')}>
          人物に聞く<span className="text-xs text-gray-500">この場面について</span>
        </button>
        {(currentProject?.characters ?? [])
          .filter(c => c.name && sel.text.includes(c.name))
          .slice(0, 4)
          .map(c => (
            <button key={c.id} type="button" className={actionBtn} onClick={() => onOpenCharacterTool('possessionChat', c.id)}>
              {c.name}と話す<span className="text-xs text-gray-500">この文に出てくる人物</span>
            </button>
          ))}
      </div>
    );
  }

  return (
    <div className="p-4 text-sm text-gray-600 dark:text-gray-300 font-['Noto_Sans_JP'] space-y-2">
      <p>
        {station?.key === 'draft'
          ? '本文の文を選ぶか、台本の人物を押すと、ここにその詳しい情報と使える道具が出ます。'
          : station?.key === 'chapter'
            ? '絵コンテの章カードを押すと、ここでその章の中身を直せます。カードはドラッグで別の段階へ動かせます。'
            : station?.key === 'plot2'
              ? 'ビート盤の段階の見出しを押すか、入力欄に入ると、ここにその段階の手がかりと道具が出ます。'
            : station?.key === 'character'
              ? 'キャスト表のカードか、相関図の人物を押すと、ここでその人の設定を直せます。カードはドラッグで別の列へ動かせます。'
            : station?.key === 'synopsis'
              ? '段落レールの段落に入るか、段階の名前を押すと、ここにその段落の手がかりと道具が出ます。'
            : '作業台で人物などを選ぶと、ここにその詳しい情報と使える道具が出ます。'}
      </p>
      <p className="text-xs text-gray-500 dark:text-gray-400">選択は Esc キーか、上の「選択を外す」で外せます。</p>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 受け取り箱（AIの生成結果の確認待ち）
// ---------------------------------------------------------------------------

export const PendingTray: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { openResult, discardResult } = usePendingResult();
  const results = useProjectPending();
  if (results.length === 0) return null;
  return (
    <section
      className={`rounded-xl border border-ai-300 dark:border-ai-800 bg-ai-50/60 dark:bg-ai-900/30 ${compact ? 'p-2' : 'p-3'} font-['Noto_Sans_JP']`}
      aria-label="受け取り箱"
    >
      <h4 className="flex items-center gap-1.5 text-sm font-bold text-ai-700 dark:text-ai-300 mb-2">
        <Inbox className="h-4 w-4" aria-hidden="true" />
        受け取り箱 {results.length}件
      </h4>
      <ul className="space-y-1.5">
        {results.map(r => (
          <li key={r.id} className="flex items-center gap-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-2.5 py-1.5">
            <span className="flex-1 min-w-0 truncate text-sm text-gray-900 dark:text-gray-100" title={r.label}>{r.label}</span>
            <button
              type="button"
              onClick={() => openResult(r.id)}
              className="flex-none px-2.5 py-1 rounded-md bg-ai-700 hover:bg-ai-800 text-white text-xs font-bold"
            >
              比べる
            </button>
            <button
              type="button"
              onClick={() => discardResult(r.id)}
              className="flex-none px-2 py-1 rounded-md border border-gray-300 dark:border-gray-600 text-xs hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              破棄
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

// ---------------------------------------------------------------------------
// AI相談 の定番の頼みごと
// ---------------------------------------------------------------------------

export const CompanionHeader: React.FC<{ mode: CompanionMode; station: Station | null }> = ({ mode, station }) => (
  <div className="flex items-center gap-2 px-3 py-2.5 border-b border-gray-200 dark:border-gray-700 font-['Noto_Sans_JP']">
    {mode === 'ai' && <MessageCircle className="h-4 w-4 text-ai-600" aria-hidden="true" />}
    <b className="text-sm text-gray-900 dark:text-white">{COMPANION_LABELS[mode]}</b>
    {station && <span className="text-xs text-gray-500 dark:text-gray-400">{station.label}の駅</span>}
  </div>
);
