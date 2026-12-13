import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, AlertCircle, Minus, ArrowRight, Home } from 'lucide-react';
import type { Step } from '../../types/common';
import { useProject } from '../../contexts/useProject';
import { Modal } from '../common/Modal';
import {
  STATIONS,
  Station,
  stationOfStep,
  stationIndex,
  stationBadge,
  gateChecks,
  GateCheck,
  TOOLS,
  requestOpenTool,
} from './stationModel';

interface RouteNavProps {
  currentStep: Step;
  onStepChange: (step: Step) => void;
}

/**
 * 新UIの路線図ナビ。旧UIの左サイドバー（縦8ステップ）の代わりに、
 * 制作ステップを一本の路線の駅として画面上部に並べる。
 */
export const RouteNav: React.FC<RouteNavProps> = ({ currentStep, onStepChange }) => {
  const { currentProject } = useProject();
  const current = stationOfStep(currentStep);
  const curIdx = current ? stationIndex(current.key) : -1;
  const next = curIdx >= 0 && curIdx < STATIONS.length - 1 ? STATIONS[curIdx + 1] : null;
  const [gateOpen, setGateOpen] = useState(false);
  const currentRef = useRef<HTMLButtonElement>(null);

  // 狭い画面では現在の駅が見える位置までスクロールする
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [currentStep]);

  const goStation = (s: Station) => {
    if (s.steps.includes(currentStep)) return;
    onStepChange(s.steps[0]);
  };

  return (
    <nav
      className="sticky top-0 z-20 bg-white/95 dark:bg-sumi-800/95 backdrop-blur border-b border-usuzumi-200 dark:border-usuzumi-700"
      aria-label="制作の路線図"
    >
      <div className="flex items-center gap-2 px-2 sm:px-4">
        <button
          type="button"
          onClick={() => onStepChange('home')}
          className="flex-none flex flex-col items-center px-2 py-2 text-xs text-sumi-500 dark:text-usuzumi-300 hover:text-ai-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-ai-500"
          title="始発（ホーム）"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          <span className="font-['Noto_Sans_JP'] mt-0.5">始発</span>
        </button>

        <ol className="flex-1 flex overflow-x-auto py-2 min-w-0" role="list">
          {STATIONS.map((s, i) => {
            const isCur = i === curIdx;
            const isDone = curIdx >= 0 && i < curIdx;
            const badge = stationBadge(s.key, currentProject);
            return (
              <li key={s.key} className="relative flex-1 min-w-[76px]">
                {i > 0 && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-[13px] right-1/2 w-full h-1 ${isDone || isCur ? '' : 'bg-usuzumi-200 dark:bg-usuzumi-700'}`}
                    style={{ background: isDone || isCur ? s.color : undefined }}
                  />
                )}
                <button
                  ref={isCur ? currentRef : undefined}
                  type="button"
                  onClick={() => goStation(s)}
                  aria-current={isCur ? 'step' : undefined}
                  className="relative w-full flex flex-col items-center rounded-lg pb-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 group"
                  title={`${s.label}：${s.description}`}
                >
                  <span
                    className={`relative z-[1] block rounded-full border-4 bg-white dark:bg-sumi-800 transition-transform group-hover:scale-110 ${isCur ? 'w-7 h-7 -mt-0.5' : 'w-6 h-6'}`}
                    style={{
                      borderColor: s.color,
                      background: isDone ? s.color : undefined,
                      boxShadow: isCur ? `0 0 0 5px ${s.color}40` : undefined,
                    }}
                  />
                  <span className={`mt-1 text-xs whitespace-nowrap font-['Noto_Sans_JP'] ${isCur ? 'font-bold text-sumi-900 dark:text-white' : 'text-sumi-600 dark:text-usuzumi-300'}`}>
                    {s.label}
                  </span>
                  {badge > 0 && (
                    <span
                      className="absolute -top-1 left-1/2 ml-2 z-[2] rounded-full bg-red-600 text-white text-[11px] leading-4 px-1.5"
                      title="この駅に残っている作業"
                    >
                      {badge}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>

        {current?.key === 'finish' && (
          <div className="flex-none hidden sm:flex rounded-lg bg-usuzumi-100 dark:bg-usuzumi-700 p-1" role="tablist" aria-label="仕上げ">
            {(['review', 'export'] as Step[]).map(st => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={currentStep === st}
                onClick={() => onStepChange(st)}
                className={`px-3 py-1.5 rounded-md text-sm font-['Noto_Sans_JP'] ${currentStep === st ? 'bg-white dark:bg-sumi-800 shadow-sm font-bold' : 'text-sumi-600 dark:text-usuzumi-300'}`}
              >
                {st === 'review' ? '分析' : '書き出し'}
              </button>
            ))}
          </div>
        )}

        {next && currentProject && (
          <button
            type="button"
            onClick={() => setGateOpen(true)}
            className="flex-none flex items-center gap-1 px-3 py-2 rounded-lg bg-ai-600 hover:bg-ai-700 text-white text-sm font-bold font-['Noto_Sans_JP'] focus:outline-none focus:ring-2 focus:ring-ai-500 focus:ring-offset-2"
          >
            <span className="hidden md:inline">{next.label}へ</span>
            <span className="md:hidden">次へ</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 狭い画面では仕上げ駅の切り替えを2段目に出す */}
      {current?.key === 'finish' && (
        <div className="sm:hidden flex gap-2 px-4 pb-2">
          {(['review', 'export'] as Step[]).map(st => (
            <button
              key={st}
              type="button"
              onClick={() => onStepChange(st)}
              className={`flex-1 px-3 py-1.5 rounded-md text-sm ${currentStep === st ? 'bg-ai-600 text-white' : 'bg-usuzumi-100 dark:bg-usuzumi-700'}`}
            >
              {st === 'review' ? '分析' : '書き出し'}
            </button>
          ))}
        </div>
      )}

      {current && next && currentProject && (
        <StationGateDialog
          isOpen={gateOpen}
          station={current}
          next={next}
          onClose={() => setGateOpen(false)}
          onProceed={() => {
            setGateOpen(false);
            onStepChange(next.steps[0]);
          }}
          onFix={check => {
            setGateOpen(false);
            if (check.tool) requestOpenTool(check.tool);
            else if (check.step && check.step !== currentStep) onStepChange(check.step);
          }}
        />
      )}
    </nav>
  );
};

interface GateProps {
  isOpen: boolean;
  station: Station;
  next: Station;
  onClose: () => void;
  onProceed: () => void;
  onFix: (check: GateCheck) => void;
}

/** 次の駅へ進む前の点検表。知らせるためのもので、未完了でも進める */
const StationGateDialog: React.FC<GateProps> = ({ isOpen, station, next, onClose, onProceed, onFix }) => {
  const { currentProject } = useProject();
  const checks = useMemo(
    () => (isOpen && currentProject ? gateChecks(station.key, currentProject) : []),
    [isOpen, currentProject, station.key],
  );

  const fixLabel = (c: GateCheck) => {
    if (c.tool) return `${TOOLS[c.tool].label}を開く`;
    if (c.step) return `${STATIONS.find(s => s.steps.includes(c.step as Step))?.label ?? ''}で入力する`;
    return null;
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`${next.label}の駅へ進む前に`} size="sm">
      <div className="font-['Noto_Sans_JP']">
        {checks.length === 0 ? (
          <p className="text-sm text-sumi-600 dark:text-usuzumi-300 py-2">この駅の点検項目はありません。</p>
        ) : (
          <ul className="divide-y divide-usuzumi-200 dark:divide-usuzumi-700">
            {checks.map((c, i) => {
              const label = c.status === 'ok' ? null : fixLabel(c);
              return (
                <li key={i} className="flex gap-3 py-2.5">
                  <span
                    className={`flex-none mt-0.5 w-6 h-6 rounded-full grid place-items-center text-white ${c.status === 'ok' ? 'bg-emerald-600' : c.status === 'todo' ? 'bg-red-600' : 'bg-usuzumi-400'}`}
                    aria-label={c.status === 'ok' ? '済み' : c.status === 'todo' ? '未完了' : '任意'}
                  >
                    {c.status === 'ok' ? <Check className="h-4 w-4" /> : c.status === 'todo' ? <AlertCircle className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
                  </span>
                  <div className="text-sm text-sumi-800 dark:text-usuzumi-100">
                    {c.text}
                    {label && (
                      <button
                        type="button"
                        onClick={() => onFix(c)}
                        className="block mt-0.5 text-red-600 dark:text-red-400 font-bold hover:underline focus:outline-none focus:ring-2 focus:ring-ai-500 rounded"
                      >
                        {label}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-sumi-500 dark:text-usuzumi-400 mt-3">
          点検は知らせるためのもので、未完了でも進めます。{station.label}にはいつでも路線図から戻れます。
        </p>
        <div className="flex flex-wrap gap-2 mt-4">
          <button
            type="button"
            onClick={onProceed}
            className="px-4 py-2.5 rounded-lg bg-ai-600 hover:bg-ai-700 text-white font-bold focus:outline-none focus:ring-2 focus:ring-ai-500 focus:ring-offset-2"
          >
            このまま{next.label}へ
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-lg border border-usuzumi-300 dark:border-usuzumi-600 text-sumi-700 dark:text-usuzumi-200 hover:bg-usuzumi-100 dark:hover:bg-usuzumi-700 focus:outline-none focus:ring-2 focus:ring-ai-500"
          >
            {station.label}に戻る
          </button>
        </div>
      </div>
    </Modal>
  );
};
