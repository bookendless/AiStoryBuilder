/**
 * 新UIの構成の駅で、選んだ段階を右の相棒パネル（選択中）に出す。
 * その段階の手がかり・前後の段階・この段階に置いた章・一貫性の指摘と、AIの道具を並べる。
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { STRUCTURE_LABELS } from './chapterBoardModel';
import {
  STAGE_HINTS,
  STAGE_LIMIT,
  peakIndex,
  stageText,
  stagesOf,
  structureOf,
  tensionOf,
} from './plotBoardModel';
import { usePlotBoardAI } from './usePlotBoardAI';
import { usePlotBoardTemp } from './plotBoardStore';

const aiBtn = 'px-2.5 py-1 rounded-full border border-ai-400 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-40';
const box = 'rounded-lg bg-gray-50 dark:bg-gray-900/50 px-2.5 py-2 text-xs text-gray-600 dark:text-gray-300';

export const PlotStageInspector: React.FC<{ stageKey: string; onAskAi: (text: string) => void }> = ({ stageKey, onAskAi }) => {
  const { currentProject } = useProject();
  const ai = usePlotBoardAI();
  usePlotBoardTemp(currentProject?.id); // 指摘が変わったら描き直す
  if (!currentProject) return null;
  const s = structureOf(currentProject);
  const stages = stagesOf(s);
  const i = stages.findIndex(x => x.key === stageKey);
  if (i < 0) {
    return <p className="p-4 text-sm text-gray-500">この段階は今の枠組み（{STRUCTURE_LABELS[s]}）にはありません。</p>;
  }
  const st = stages[i];
  const hint = STAGE_HINTS[st.key];
  const text = stageText(currentProject, st.key);
  const t = tensionOf(currentProject, s);
  const busy = ai.isStageBusy(st.key);
  const prev = stages[i - 1];
  const next = stages[i + 1];
  const chapters = currentProject.chapters.map((c, n) => ({ c, n })).filter(({ c }) => c.stage === st.key);
  const issues = (ai.issuesFor(currentProject) ?? []).filter(x => x.key === st.key);
  const clip = (v: string) => (v.length > 80 ? `${v.slice(0, 80)}…` : v || '（空）');

  return (
    <div className="p-3 space-y-2.5 font-['Noto_Sans_JP']">
      <div className={box}>
        <b className="text-sm text-gray-900 dark:text-white">{st.label}</b>（{hint?.desc}）<br />{hint?.ph}
      </div>
      <div className={box}>
        緊張 {t[i]} / 100{i === peakIndex(t) ? '・山場' : ''}<br />
        <span className={text.length > STAGE_LIMIT ? 'text-red-600 font-bold' : ''}>{text.length}/{STAGE_LIMIT}字{text.length > STAGE_LIMIT ? '（長すぎます）' : ''}</span>
      </div>
      {prev && <div className={box}><b className="text-gray-800 dark:text-gray-100">前の段階「{prev.label}」</b><br />{clip(stageText(currentProject, prev.key))}</div>}
      {next
        ? <div className={box}><b className="text-gray-800 dark:text-gray-100">次の段階「{next.label}」</b><br />{clip(stageText(currentProject, next.key))}</div>
        : <div className={box}><b className="text-gray-800 dark:text-gray-100">物語の種の結末</b><br />{currentProject.plot?.ending?.trim() || '（物語の種でまだ決めていません）'}</div>}

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">この段階のAI（案は盤の上に出ます）</h3>
      <div className="flex flex-wrap gap-1.5">
        {busy && <span className="text-xs text-gray-500"><Loader2 className="inline h-3 w-3 animate-spin mr-1" aria-hidden="true" />考えています…</span>}
        <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposeStage(st.key, text.trim() ? 'expand' : 'write')}>{text.trim() ? '膨らませる' : '書いてもらう'}</button>
        {text.trim() && <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposeStage(st.key, 'shorten')}>短くする</button>}
        <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposeStage(st.key, 'alt')}>別の案</button>
      </div>

      {issues.length > 0 && (
        <>
          <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">一貫性の指摘</h3>
          {issues.map((x, n) => (
            <div key={n} className="border-l-2 border-amber-500 pl-2 text-xs text-gray-700 dark:text-gray-300 space-y-1">
              <p>{x.issue}</p>
              {x.suggestion && <p className="text-gray-500">提案：{x.suggestion}</p>}
              <button type="button" disabled={busy} className={aiBtn} onClick={() => void ai.proposeStage(st.key, 'fix', { issue: x.issue, suggestion: x.suggestion })}>この指摘の直し案</button>
            </div>
          ))}
        </>
      )}

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">章立てで、この段階に置いた章</h3>
      {chapters.length
        ? <ul className="list-disc pl-5 text-xs text-gray-700 dark:text-gray-300">{chapters.map(({ c, n }) => <li key={c.id}>第{n + 1}章「{c.title || '無題'}」</li>)}</ul>
        : <p className="text-xs text-gray-500">まだありません</p>}

      <button
        type="button"
        onClick={() => onAskAi(`構成の「${st.label}」の段階は、物語全体の中で役目を果たせていますか。弱ければ強める案もください。`)}
        className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-left hover:bg-gray-50 dark:hover:bg-gray-700"
      >
        この段階についてAIに相談
      </button>
    </div>
  );
};
