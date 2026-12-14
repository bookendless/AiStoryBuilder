/**
 * 分析の駅の小さな部品（重さの札・AIを使うかの札）。診断書と右パネルで共有する。
 */
import React from 'react';
import { SEVERITY_LABEL, SEV_STYLE, type FindingWithDone } from './reviewModel';

export const SevBadge: React.FC<{ f: FindingWithDone }> = ({ f }) => {
  const k = f.done ? 'done' : f.sev;
  return <span className={`inline-block shrink-0 rounded-md px-1.5 text-[11px] font-bold leading-5 ${SEV_STYLE[k].badge}`}>{f.done ? '直した' : SEVERITY_LABEL[f.sev]}</span>;
};

export const CostTag: React.FC<{ ai: boolean; label?: string }> = ({ ai, label }) => (
  <span className={`ml-1 inline-block rounded-full border px-1.5 text-[10px] leading-4 whitespace-nowrap ${ai ? 'border-ai-400 text-ai-700 dark:text-ai-300' : 'border-gray-300 dark:border-gray-600 text-gray-500'}`}>{label ?? (ai ? 'AI' : 'AIなし')}</span>
);

