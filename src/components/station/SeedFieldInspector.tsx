/**
 * 新UIの物語の種の駅で、選んだ問いを右の相棒パネル（選択中）に出す。
 * 問いと手がかり・種の強さの見立て・つながる問い・AI・ほかの作品の例を並べる。AIの案は問いのカードに点線で出る。
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { SAMPLES, SeedKey, clip, fieldOf, isFilled, seedValue } from './seedModel';
import { selectSeedField, showSeedProposal, useSeedTemp } from './seedStore';
import { useSeedAI } from './useSeedAI';

const aiBtn = 'px-2.5 py-1 rounded-full border border-ai-400 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-40';
const box = 'rounded-lg bg-gray-50 dark:bg-gray-900/50 px-2.5 py-2 text-xs text-gray-600 dark:text-gray-300';
const rowBtn = 'w-full text-left rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 text-xs hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700';

export const SeedFieldInspector: React.FC<{ fieldKey: SeedKey; onAskAi: (text: string) => void }> = ({ fieldKey, onAskAi }) => {
  const { currentProject } = useProject();
  const ai = useSeedAI();
  const temp = useSeedTemp(currentProject?.id);
  if (!currentProject) return null;
  const f = fieldOf(fieldKey);
  const plot = currentProject.plot;
  const v = seedValue(plot, fieldKey);
  const busy = ai.fieldBusy(fieldKey);
  const diag = temp.diag?.filter(d => d.field === fieldKey) ?? [];

  return (
    <div className="p-3 space-y-2.5 font-['Noto_Sans_JP']">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: f.color }} aria-hidden="true" />
        <b className="text-base font-['Noto_Serif_JP'] text-gray-900 dark:text-white">{f.label}</b>
        <span className={`ml-auto text-[11px] ${v.length > f.max ? 'text-red-600' : 'text-gray-500'}`}>{v.length}/{f.max}字</span>
      </div>
      <p className="text-sm text-gray-800 dark:text-gray-200">{f.question}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">手がかり：{f.hint}</p>
      {diag.map(d => (
        <div key={d.key} className="rounded-lg bg-ai-50 dark:bg-gray-900/60 px-2.5 py-2 text-xs text-gray-700 dark:text-gray-200">
          種の強さ「{d.label}」{d.score}/5：{d.comment}
        </div>
      ))}

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">つながる問い（ここを変えたら見直す）</h3>
      {f.related.map(r => (
        <button key={r} type="button" className={rowBtn} onClick={() => selectSeedField(r, true)}>
          <b className="text-gray-800 dark:text-gray-100">{fieldOf(r).label}</b>
          <span className="block text-gray-500">{isFilled(plot, r) ? clip(seedValue(plot, r), 40) : '空き'}</span>
        </button>
      ))}

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">AIに頼む（案は問いのカードに出ます）</h3>
      <div className="flex flex-wrap gap-1.5">
        {busy
          ? <span className="text-xs text-gray-500"><Loader2 className="inline h-3 w-3 animate-spin mr-1" aria-hidden="true" />考えています…</span>
          : (
            <>
              <button type="button" className={aiBtn} title="押したときに1回だけAIを使います" onClick={() => { selectSeedField(fieldKey, true); void ai.alts(fieldKey); }}>{v.trim() ? '違う方向の案を3つ' : '案を3つ'}</button>
              <button type="button" className={aiBtn} title="押したときに1回だけAIを使います" onClick={() => { selectSeedField(fieldKey, true); void ai.one(fieldKey, 'fit'); }}>ほかの欄に合わせて直す</button>
            </>
          )}
      </div>

      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 pt-1">ほかの作品の例（押すと案として出ます）</h3>
      {SAMPLES[fieldKey].map(s => (
        <button key={s} type="button" className={rowBtn} onClick={() => { showSeedProposal(currentProject.id, fieldKey, { dir: '例から', text: s }); selectSeedField(fieldKey, true); }}>{s}</button>
      ))}

      <div className={box}>
        <button type="button" className="underline text-ai-700 dark:text-ai-300" onClick={() => onAskAi(`物語の種の「${f.label}」をもっと強くするには、どうすればいいですか。`)}>この問いについてAIに相談する</button>
      </div>
    </div>
  );
};
