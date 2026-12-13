import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, ChevronDown, ChevronRight, Lock, StickyNote, X } from 'lucide-react';
import type { Step } from '../../types/common';
import type { FeatureKey } from '../../constants/features';
import { useProject } from '../../contexts/useProject';
import {
  stationOfStep,
  toolsForStation,
  lockReason,
  PHASE_LABELS,
  TOOLS,
  ToolId,
  ToolKind,
  canDock,
} from './stationModel';
import { Nudge, NudgeAction, loadDismissed, saveDismissed, visibleNudges } from './nudges';

const KIND_STYLE: Record<ToolKind, { dot: string; label: string }> = {
  shelf: { dot: 'bg-sky-500', label: '資料' },
  lens: { dot: 'bg-pink-500', label: '検査' },
  action: { dot: 'bg-emerald-500', label: '行動' },
};

/** 人物を選んでから開く道具 */
const NEEDS_CHARACTER: ToolId[] = ['possessionChat', 'characterDiary'];

interface StationToolsPanelProps {
  currentStep: Step;
  /** この駅の AI 支援パネル（既存の各ステップ用パネル） */
  assistContent: React.ReactNode | null;
  featureFlags: Partial<Record<FeatureKey, boolean>>;
  onOpenTool: (tool: ToolId, characterId?: string) => void;
  /** 付箋の操作（道具を開く・物語状態を確定する・駅を移る） */
  onNudgeAction: (action: NudgeAction) => void;
}

/**
 * 新UIの右パネル「この駅の道具」。旧UIの「支援」「ツール」2タブを1枚にまとめ、
 * 道具を「始める前に／作業中／章を書き終えたら／次の駅へ進む前に」の順に並べる。
 */
export const StationToolsPanel: React.FC<StationToolsPanelProps> = ({
  currentStep,
  assistContent,
  featureFlags,
  onOpenTool,
  onNudgeAction,
}) => {
  const { currentProject } = useProject();
  const station = stationOfStep(currentStep);
  const [assistOpen, setAssistOpen] = useState(true);
  const [picking, setPicking] = useState<ToolId | null>(null);
  const projectId = currentProject?.id ?? null;
  const [dismissed, setDismissed] = useState<Set<string>>(() => (projectId ? loadDismissed(projectId) : new Set()));
  useEffect(() => {
    setDismissed(projectId ? loadDismissed(projectId) : new Set());
  }, [projectId]);
  const nudges = useMemo<Nudge[]>(
    () => (station && currentProject ? visibleNudges(station.key, currentProject, dismissed) : []),
    [station, currentProject, dismissed],
  );
  const dismiss = (id: string) => {
    if (!projectId) return;
    const next = new Set(dismissed).add(id);
    setDismissed(next);
    saveDismissed(projectId, next);
  };

  if (!station) {
    return (
      <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
        プロジェクトを選ぶと、その駅で使う道具がここに並びます
      </div>
    );
  }

  // 人物は資料棚でしか開けないので、資料棚のない狭い画面では出さない
  const groups = toolsForStation(station.key, featureFlags)
    .map(g => ({ ...g, items: g.items.filter(i => i.tool !== 'characters' || canDock()) }))
    .filter(g => g.items.length > 0);
  const characters = currentProject?.characters ?? [];

  const handleClick = (tool: ToolId) => {
    if (NEEDS_CHARACTER.includes(tool)) {
      if (characters.length === 1) onOpenTool(tool, characters[0].id);
      else setPicking(picking === tool ? null : tool);
      return;
    }
    onOpenTool(tool);
  };

  const phaseBlock = (title: string, children: React.ReactNode, key: string) => (
    <section key={key} className="mb-4" aria-label={title}>
      <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5 ml-1 font-['Noto_Sans_JP']">{title}</h4>
      <div className="space-y-1.5">{children}</div>
    </section>
  );

  return (
    <div className="p-3 font-['Noto_Sans_JP'] animate-fadeIn">
      <div className="mb-3 px-1">
        <p className="text-xs text-gray-500 dark:text-gray-400">この駅の道具</p>
        <p className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <span className="inline-block w-3 h-3 rounded-full" style={{ background: station.color }} aria-hidden="true" />
          {station.label}
        </p>
        <div className="flex flex-wrap gap-3 mt-1 text-[11px] text-gray-500 dark:text-gray-400">
          {(Object.keys(KIND_STYLE) as ToolKind[]).map(k => (
            <span key={k} className="flex items-center gap-1">
              <span className={`w-2 h-2 rounded-sm ${KIND_STYLE[k].dot}`} aria-hidden="true" />
              {KIND_STYLE[k].label}
            </span>
          ))}
        </div>
      </div>

      {nudges.length > 0 && (
        <section className="mb-4 space-y-2" aria-label="編集者の付箋">
          {nudges.map(n => (
            <div key={n.id} className="relative rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-3 pr-9">
              <p className="flex gap-1.5 text-sm text-gray-900 dark:text-gray-100">
                <StickyNote className="flex-none h-4 w-4 mt-0.5 text-red-500" aria-hidden="true" />
                <span>{n.text}</span>
              </p>
              <button
                type="button"
                onClick={() => onNudgeAction(n.action)}
                className="mt-2 ml-5 px-3 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
              >
                {n.actionLabel}
              </button>
              <button
                type="button"
                onClick={() => dismiss(n.id)}
                className="absolute top-1.5 right-1.5 p-1.5 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-red-100 dark:hover:bg-red-900/40"
                aria-label="この付箋を閉じる"
                title="閉じる（状況が変わるとまた出ます）"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </section>
      )}

      {groups.map(({ phase, items }) => {
        const toolButtons = items.map(({ tool, hint }) => {
          const reason = lockReason(tool, currentProject);
          const def = TOOLS[tool];
          return (
            <div key={`${phase}-${tool}`}>
              <button
                type="button"
                onClick={() => (reason ? undefined : handleClick(tool))}
                aria-disabled={!!reason}
                className={`w-full flex items-start gap-2 text-left px-3 py-2 rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-ai-500 ${reason
                  ? 'border-dashed border-gray-300 dark:border-gray-600 opacity-70 cursor-not-allowed'
                  : 'border-gray-200 dark:border-gray-700 hover:border-ai-400 hover:bg-ai-50 dark:hover:bg-gray-700'
                  }`}
              >
                <span className={`flex-none mt-1.5 w-2 h-2 rounded-sm ${KIND_STYLE[def.kind].dot}`} aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{def.label}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{reason ?? hint}</span>
                </span>
                {reason && <Lock className="flex-none h-3.5 w-3.5 mt-1 text-gray-400" aria-hidden="true" />}
              </button>
              {picking === tool && !reason && (
                <div className="mt-1 ml-4 flex flex-wrap gap-1" role="group" aria-label="人物を選ぶ">
                  {characters.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setPicking(null);
                        onOpenTool(tool, c.id);
                      }}
                      className="px-2.5 py-1 rounded-full text-xs bg-ai-50 dark:bg-gray-700 text-ai-700 dark:text-ai-200 hover:bg-ai-100 dark:hover:bg-gray-600"
                    >
                      {c.name || '名前なし'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        });

        return phaseBlock(PHASE_LABELS[phase], toolButtons, phase);
      })}

      {/* 各ステップの AI 支援パネルは長いので、道具の時期の一覧の後に置く */}
      {assistContent && (
      <section className="mb-2" aria-label="この駅のAI支援">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
          <button
            type="button"
            onClick={() => setAssistOpen(v => !v)}
            aria-expanded={assistOpen}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm font-semibold text-gray-900 dark:text-white"
          >
            <Sparkles className="h-4 w-4 text-pink-500" aria-hidden="true" />
            <span className="flex-1 text-left">この駅のAI支援</span>
            {assistOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          {assistOpen && <div className="border-t border-gray-200 dark:border-gray-700">{assistContent}</div>}
        </div>
      </section>
      )}
    </div>
  );
};
