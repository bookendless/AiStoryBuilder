/**
 * 新UIのあらすじの駅で、選んだ段落を右の相棒パネル（選択中）に出す。
 * 段階・字数・構成メモとずれ・前後の段落・この段階に置いた章と、AIの道具を並べる。
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { STAGE_HINTS, stageText, stagesOf, structureOf } from './plotBoardModel';
import { memoDrift, railOf } from './synopsisRailModel';
import { paraKey, useSynopsisRailTemp, useSynopsisTarget } from './synopsisRailStore';
import { useSynopsisRailAI } from './useSynopsisRailAI';

const aiBtn = 'px-2.5 py-1 rounded-full border border-ai-400 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-40';
const box = 'rounded-lg bg-gray-50 dark:bg-gray-900/50 px-2.5 py-2 text-xs text-gray-600 dark:text-gray-300';

export const SynopsisParaInspector: React.FC<{ index: number; onAskAi: (text: string) => void }> = ({ index, onAskAi }) => {
  const { currentProject } = useProject();
  const target = useSynopsisTarget();
  const ai = useSynopsisRailAI(target);
  useSynopsisRailTemp(currentProject?.id); // 案が届いたら描き直す
  if (!currentProject) return null;
  const rail = railOf(currentProject);
  const p = rail[index];
  if (!p) return <p className="p-4 text-sm text-gray-500">この段落はもうありません。</p>;
  const stages = stagesOf(structureOf(currentProject));
  const st = p.stage ? stages.find(x => x.key === p.stage) : undefined;
  const v = p.text.trim();
  const busy = ai.isParaBusy(paraKey(index));
  const memo = st ? stageText(currentProject, st.key).trim() : '';
  const drift = st ? memoDrift(currentProject, rail, st.key) : [];
  const prev = rail.slice(0, index).reverse().find(x => x.text.trim());
  const next = rail.slice(index + 1).find(x => x.text.trim());
  const chapters = st ? currentProject.chapters.map((c, n) => ({ c, n })).filter(({ c }) => c.stage === st.key) : [];
  const clip = (t: string) => (t.length > 70 ? `${t.slice(0, 70)}…` : t);

  return (
    <div className="p-3 space-y-2.5 font-['Noto_Sans_JP']">
      <div className={box}>
        <b className="text-sm text-gray-900 dark:text-white">{st ? st.label : '段階未定'}</b>{st ? `（${STAGE_HINTS[st.key]?.desc ?? ''}）` : ''}<br />
        {v.length}字{p.tentative && v ? '・段階は仮の割り振り' : ''}
      </div>
      {st && (
        <div className={box}>
          <b className="text-gray-800 dark:text-gray-100">構成メモ</b><br />
          {memo || '（構成の駅でまだ書いていません）'}
          {drift.length > 0 && <span className="block mt-1 text-amber-700 dark:text-amber-300">△「{drift.join('」「')}」があらすじに出てきません</span>}
        </div>
      )}
      {prev && <div className={box}><b className="text-gray-800 dark:text-gray-100">前の段落</b><br />{clip(prev.text.trim())}</div>}
      {next
        ? <div className={box}><b className="text-gray-800 dark:text-gray-100">次の段落</b><br />{clip(next.text.trim())}</div>
        : <div className={box}><b className="text-gray-800 dark:text-gray-100">物語の種の結末</b><br />{currentProject.plot?.ending?.trim() || '（物語の種でまだ決めていません）'}</div>}

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">この段落のAI（案はレールの上に出ます）</h3>
      <div className="flex flex-wrap gap-1.5">
        {busy && <span className="text-xs text-gray-500"><Loader2 className="inline h-3 w-3 animate-spin mr-1" aria-hidden="true" />考えています…</span>}
        {v ? (
          <>
            <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposePara({ index }, 'fit')}>前後に合わせて書き直す</button>
            <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposePara({ index }, 'shorten')}>短く</button>
            <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposePara({ index }, 'lengthen')}>長く</button>
          </>
        ) : (
          <button type="button" disabled={busy || !st} className={aiBtn} onClick={() => void ai.proposePara({ index }, 'write')}>構成メモから書いてもらう</button>
        )}
      </div>

      {st && (
        <>
          <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">章立てで「{st.label}」に置いた章</h3>
          {chapters.length
            ? <ul className="list-disc pl-5 text-xs text-gray-700 dark:text-gray-300">{chapters.map(({ c, n }) => <li key={c.id}>第{n + 1}章「{c.title || '無題'}」</li>)}</ul>
            : <p className="text-xs text-gray-500">まだありません</p>}
        </>
      )}

      <button
        type="button"
        onClick={() => onAskAi(`あらすじの${st ? `「${st.label}」の` : ''}この段落は、あらすじ全体の流れの中で役目を果たせていますか。\n段落：${v.slice(0, 400)}`)}
        className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-left hover:bg-gray-50 dark:hover:bg-gray-700"
      >
        この段落についてAIに相談
      </button>
    </div>
  );
};
