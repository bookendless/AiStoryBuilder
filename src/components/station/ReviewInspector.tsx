/**
 * 新UIの分析の駅で、選んだ所見・章を右の相棒パネル（選択中）に出す。
 */
import React from 'react';
import { useProject } from '../../contexts/useProject';
import { chapterName } from './reviewModel';
import { useFindings, useReviewOps, runFindingAction } from './useReview';
import { CostTag, SevBadge } from './ReviewParts';
import { requestEvaluationOf } from './reviewStore';
import { openChapterInDraft, requestOpenTool } from './stationModel';
import { requestCompanion, setStationSelection } from './selection';

const rowBtn = 'w-full flex items-center justify-between gap-2 text-left rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 text-xs hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700';
const h3 = 'text-xs font-bold text-gray-500 dark:text-gray-400 pt-1';

export const FindingInspector: React.FC<{ id: string; onAskAi: (text: string) => void }> = ({ id, onAskAi }) => {
  const { currentProject } = useProject();
  const { findings, metrics } = useFindings();
  const ops = useReviewOps();
  const f = findings.find(x => x.id === id);
  if (!currentProject) return null;
  if (!f) return <p className="p-4 text-sm text-gray-500">この所見はもうありません（直したか、記録が変わった可能性があります）。</p>;
  const byId = new Map(metrics.chapters.map(m => [m.chapterId, m]));
  const select = (chapterId: string) => { setStationSelection({ kind: 'chapter', id: chapterId }); requestCompanion({ mode: 'sel' }); };

  return (
    <div className="p-3 space-y-2.5 font-['Noto_Sans_JP']">
      <div className="flex items-start gap-2">
        <SevBadge f={f} />
        <b className="text-sm text-gray-900 dark:text-white">{f.title}</b>
      </div>
      {f.body && <p className="text-[13px] text-gray-700 dark:text-gray-300">{f.body}</p>}
      {f.quote && <blockquote className="border-l-2 border-gray-300 dark:border-gray-600 pl-2 font-['Noto_Serif_JP'] text-[13px] text-gray-700 dark:text-gray-300">{f.quote}</blockquote>}
      <p className="text-[11px] text-gray-500">出どころ：{f.source}<CostTag ai={f.ai} label={f.ai ? 'AIの見立て' : 'AIなしの計測'} /></p>

      {f.chapterIds.length > 0 && (
        <>
          <h3 className={h3}>関わる章</h3>
          {f.chapterIds.map(cid => {
            const c = currentProject.chapters.find(x => x.id === cid);
            const m = byId.get(cid);
            return (
              <button key={cid} type="button" className={rowBtn} onClick={() => select(cid)}>
                <span>{chapterName(currentProject, cid)} {c?.title}</span>
                <span className="text-gray-500">{m ? `${m.totalChars.toLocaleString()}字` : '本文なし'}</span>
              </button>
            );
          })}
        </>
      )}

      {f.sev !== 'good' && !f.done && (
        <>
          <h3 className={h3}>直し方</h3>
          {f.actions.map((a, i) => <button key={i} type="button" className={rowBtn} onClick={() => runFindingAction(currentProject.id, a)}>{a.label}<span className="text-gray-500">開く</span></button>)}
          {f.doneBy !== 'none'
            ? <button type="button" className={rowBtn} onClick={() => ops.markDone(f)}>直した<span className="text-gray-500">{f.doneBy === 'consistency' ? '指摘を解決済みに' : '次のAI点検で確かめる'}</span></button>
            : <p className="text-[11px] text-gray-500">本文を直すと、その場で測り直して消えます（AIなし）。</p>}
          {f.doneBy === 'consistency' && <button type="button" className={rowBtn} onClick={() => ops.ignore(f)}>見送る<span className="text-gray-500">直さない</span></button>}
        </>
      )}
      {f.done && <button type="button" className={rowBtn} onClick={() => ops.unmark(f)}>「直した」を戻す</button>}

      <h3 className={h3}>AIに頼む</h3>
      <button type="button" className={rowBtn} onClick={() => onAskAi(`診断書の所見「${f.title}」の直し方の案を、具体的に3つください。`)}>直し方の案を聞く<CostTag ai label="AI相談" /></button>
    </div>
  );
};

export const ReviewChapterInspector: React.FC<{ chapterId: string; onAskAi: (text: string) => void }> = ({ chapterId, onAskAi }) => {
  const { currentProject } = useProject();
  const { findings, metrics } = useFindings();
  if (!currentProject) return null;
  const i = currentProject.chapters.findIndex(c => c.id === chapterId);
  const c = currentProject.chapters[i];
  if (!c) return <p className="p-4 text-sm text-gray-500">この章は見つかりません。</p>;
  const m = metrics.chapters.find(x => x.chapterId === chapterId);
  const emo = currentProject.emotionMap?.chapters.find(x => x.chapterId === chapterId);
  const list = findings.filter(f => f.chapterIds.includes(chapterId));
  const selectFinding = (id: string) => { setStationSelection({ kind: 'finding', id }); requestCompanion({ mode: 'sel' }); };

  return (
    <div className="p-3 space-y-2.5 font-['Noto_Sans_JP']">
      <b className="block font-['Noto_Serif_JP'] text-base text-gray-900 dark:text-white">第{i + 1}章 {c.title}</b>
      <p className="text-xs text-gray-500">
        {m ? `${m.totalChars.toLocaleString()}字・決まり文句 ${m.slopDensity.toFixed(1)}/1000字・会話 ${Math.round(m.dialogueRatio * 100)}%` : '本文がまだありません'}
        {emo ? `・感情 ${Math.round(emo.overallScore)}` : ''}
      </p>
      <h3 className={h3}>この章の所見 {list.length}件</h3>
      {list.length
        ? list.map(f => <button key={f.id} type="button" className={`${rowBtn} justify-start`} onClick={() => selectFinding(f.id)}><SevBadge f={f} /><span className="flex-1">{f.title}</span></button>)
        : <p className="text-xs text-gray-500">所見はありません。</p>}
      <h3 className={h3}>この章で</h3>
      <button type="button" className={rowBtn} onClick={() => openChapterInDraft(currentProject.id, chapterId)}>執筆の駅で開く<span className="text-gray-500">本文へ</span></button>
      <button type="button" className={rowBtn} onClick={() => requestEvaluationOf(currentProject.id, chapterId)}>この章だけ講評してもらう<CostTag ai label="AI 1回" /></button>
      <button type="button" className={rowBtn} onClick={() => requestOpenTool('consistencyGuard')}>整合性チェックを開く<CostTag ai label="章を選んで点検" /></button>
      <button type="button" className={rowBtn} onClick={() => onAskAi(`第${i + 1}章「${c.title}」で、直すならどこから手を付けるべきか教えてください。`)}>この章についてAIに相談<CostTag ai label="AI相談" /></button>
    </div>
  );
};
