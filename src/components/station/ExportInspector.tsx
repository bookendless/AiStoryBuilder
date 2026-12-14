/**
 * 書き出しの駅で章を選んだときの右パネル（選択中）。
 * その章が整えでどう変わるかと、コピー・投稿済みの操作を出す。
 */
import React from 'react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import { COUNT_LABEL, DESTS, FormatCounts, episodesOf, epLabel, formatFor } from './exportModel';
import { copyText, markCopied, showExportSample } from './exportStore';
import { useExportOps } from './useExportOps';
import { openChapterInDraft } from './stationModel';
import { CostTag } from './ExportParts';

const h3 = 'text-xs font-bold text-gray-500 dark:text-gray-400 pt-1';
const rowBtn = 'w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs text-left hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700';

export const ExportChapterInspector: React.FC<{ chapterId: string; onAskAi: (text: string) => void }> = ({ chapterId, onAskAi }) => {
  const { currentProject } = useProject();
  const { showSuccess, showError } = useToast();
  const { prefs, setPosted } = useExportOps();
  if (!currentProject) return null;
  const i = currentProject.chapters.findIndex(c => c.id === chapterId);
  const c = currentProject.chapters[i];
  if (!c) return <p className="p-4 text-sm text-gray-500">この章は見つかりません。</p>;
  const f = formatFor(prefs, c.draft ?? '');
  const dest = DESTS.find(d => d.key === prefs.dest)!;
  const eps = prefs.dest === 'web' ? episodesOf(currentProject, prefs.web.epmax, prefs.web.split).filter(e => e.chapterId === chapterId) : [];
  const posted = currentProject.exportStation?.posted ?? {};
  const chars = Array.from((c.draft ?? '').replace(/\s/g, '')).length;
  const copy = async (text: string, key: string | null, msg: string) => {
    if (!(await copyText(text))) { showError('クリップボードにコピーできませんでした'); return; }
    if (key) markCopied(currentProject.id, key);
    showSuccess(msg);
  };

  return (
    <div className="p-3 space-y-2 font-['Noto_Sans_JP']">
      <b className="block font-['Noto_Serif_JP'] text-base text-gray-900 dark:text-white">第{i + 1}章 {c.title}</b>
      <p className="text-xs text-gray-500">{c.draft?.trim() ? `${chars.toLocaleString()}字` : '本文がまだありません（書き出しでは飛ばします）'}</p>
      <h3 className={h3}>整えで変わる所（{dest.label}）</h3>
      {(Object.keys(COUNT_LABEL) as (keyof FormatCounts)[]).filter(k => f.counts[k]).map(k => (
        <div key={k} className="flex text-xs"><span>{COUNT_LABEL[k]}</span><span className="ml-auto text-gray-500">{f.counts[k]}か所</span></div>
      ))}
      {!f.total && <p className="text-xs text-gray-500">変わる所はありません。</p>}
      <button type="button" className={rowBtn} onClick={() => showExportSample(chapterId)}>この章の見本を見る<span className="text-gray-500">左の見本へ</span></button>
      {eps.length > 0 && <h3 className={h3}>投稿</h3>}
      {eps.map(ep => (
        <div key={ep.key} className="space-y-1">
          {eps.length > 1 && <p className="text-xs text-gray-600 dark:text-gray-300">{epLabel(ep)}「{ep.title}」</p>}
          <button type="button" className={rowBtn} onClick={() => void copy(ep.title, null, `${epLabel(ep)}の題をコピーしました`)}>題をコピー<span className="text-gray-500">サブタイトル欄へ</span></button>
          <button type="button" className={rowBtn} onClick={() => { const t = formatFor(prefs, ep.text); void copy(t.text, ep.key, `${epLabel(ep)}の本文をコピーしました（整え ${t.total}か所込み）`); }}>本文をコピー<span className="text-gray-500">整え込み</span></button>
          <button type="button" className={rowBtn} onClick={() => setPosted(ep.key, !posted[ep.key], epLabel(ep))}>{posted[ep.key] ? '投稿済みを取り消す' : '投稿済みにする'}<span className="text-gray-500">{posted[ep.key] ? new Date(posted[ep.key]).toLocaleDateString('ja-JP') : 'まだ'}</span></button>
        </div>
      ))}
      <h3 className={h3}>この章で</h3>
      <button type="button" className={rowBtn} onClick={() => openChapterInDraft(currentProject.id, chapterId)}>執筆の駅で開く<span className="text-gray-500">本文を直す</span></button>
      <button type="button" className={rowBtn} onClick={() => onAskAi(`第${i + 1}話「${c.title}」のサブタイトルを、続きを読みたくなる形にする案を3つください。`)}>続きが気になる題の案<CostTag ai label="AI相談" /></button>
    </div>
  );
};
