import React from 'react';
import { Glasses } from 'lucide-react';
import type { Project } from '../../types/project/project';
import { LENS_LABELS, LensKey, LensMark, emotionSeries } from './chapterLens';
import { requestOpenTool } from './stationModel';

const ALL: LensKey[] = ['foreshadowing', 'consistency', 'emotion'];

const EMPTY_HINT: Record<LensKey, { text: string; tool: 'foreshadowings' | 'consistencyGuard' | 'emotionMap' }> = {
  foreshadowing: { text: '伏線がまだ登録されていません', tool: 'foreshadowings' },
  consistency: { text: '整合性ガードをまだ実行していません', tool: 'consistencyGuard' },
  emotion: { text: '感情マップの分析がまだありません', tool: 'emotionMap' },
};

interface ChapterLensBarProps {
  project: Project;
  lenses: Set<LensKey>;
  onToggle: (k: LensKey) => void;
}

/** 章立て一覧の上に置く、レンズの切り替えと感情曲線 */
export const ChapterLensBar: React.FC<ChapterLensBarProps> = ({ project, lenses, onToggle }) => {
  const hasData: Record<LensKey, boolean> = {
    foreshadowing: (project.foreshadowings?.length ?? 0) > 0,
    consistency: (project.consistencyReports?.length ?? 0) > 0,
    emotion: (project.emotionMap?.chapters.length ?? 0) > 0,
  };
  const series = lenses.has('emotion') ? emotionSeries(project) : [];
  const pts = series
    .map((v, i) => (v === null ? null : [series.length > 1 ? (i / (series.length - 1)) * 100 : 50, 50 - v * 0.45] as const))
    .filter((x): x is readonly [number, number] => x !== null);

  return (
    <div className="mt-3 font-['Noto_Sans_JP']">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="検査レンズ">
        <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
          <Glasses className="h-4 w-4" aria-hidden="true" />レンズ
        </span>
        {ALL.map(k => (
          <button
            key={k}
            type="button"
            aria-pressed={lenses.has(k)}
            onClick={() => onToggle(k)}
            className={`px-3 py-1 rounded-full text-sm border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${lenses.has(k)
              ? 'bg-sumi-800 text-white border-sumi-800 dark:bg-white dark:text-sumi-900 dark:border-white'
              : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:border-gray-500'
              }`}
          >
            {LENS_LABELS[k]}
          </button>
        ))}
      </div>
      {ALL.filter(k => lenses.has(k) && !hasData[k]).map(k => (
        <p key={k} className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {LENS_LABELS[k]}レンズ：{EMPTY_HINT[k].text}。
          <button type="button" onClick={() => requestOpenTool(EMPTY_HINT[k].tool)} className="ml-1 text-ai-600 dark:text-ai-300 font-bold hover:underline">
            開く
          </button>
        </p>
      ))}
      {lenses.has('emotion') && pts.length > 1 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="mt-2 w-full h-16 rounded-lg bg-pink-50/60 dark:bg-pink-950/20" role="img" aria-label="章ごとの感情の起伏">
          <line x1="0" x2="100" y1="50" y2="50" stroke="currentColor" className="text-gray-300 dark:text-gray-600" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <polyline fill="none" stroke="#e0467c" strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={pts.map(p => p.join(',')).join(' ')} />
        </svg>
      )}
    </div>
  );
};

const MARK_STYLE: Record<LensMark['kind'], string> = {
  plant: 'bg-teal-600 text-white',
  hint: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200',
  payoff: 'bg-red-600 text-white',
  plannedPayoff: 'border border-dashed border-red-500 text-red-700 dark:text-red-300',
  issue: 'bg-amber-500 text-white',
  emotion: '',
};

/** 章カードの中に出す印 */
export const LensMarks: React.FC<{ marks: LensMark[] }> = ({ marks }) => (
  <div className="flex flex-wrap items-center gap-1 mt-1.5">
    {marks.map((m, i) =>
      m.kind === 'emotion' ? (
        <span key={i} className="inline-flex items-center gap-1 text-[11px] text-pink-700 dark:text-pink-300" title={m.label}>
          <span className="w-16 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
            <span className="block h-full bg-pink-500" style={{ width: `${m.value ?? 0}%` }} />
          </span>
          {m.label}
        </span>
      ) : (
        <span key={i} className={`px-1.5 py-0.5 rounded text-[11px] leading-tight ${MARK_STYLE[m.kind]}`}>{m.label}</span>
      ),
    )}
  </div>
);
