import React, { useEffect, useState } from 'react';
import { Globe, FileText, Network, Calendar, Bookmark, Image, Maximize2, Minimize2 } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { ModalDockContext } from '../common/modalDock';
import { WorldSettingsManager } from '../tools/WorldSettingsManager';
import { GlossaryManager } from '../tools/GlossaryManager';
import { RelationshipDiagram } from '../tools/RelationshipDiagram';
import { TimelineViewer } from '../tools/TimelineViewer';
import { ForeshadowingTracker } from '../tools/ForeshadowingTracker';
import { getAllFeatureFlags } from '../../constants/features';
import { DOCKABLE_TOOLS, DockableTool, OPEN_SHELF_EVENT, lockReason, requestOpenTool, TOOLS, ToolId, unplannedForeshadowings } from './stationModel';
import type { Project } from '../../types/project/project';

const ICONS: Record<DockableTool | 'imageBoard', React.ComponentType<{ className?: string }>> = {
  worldSettings: Globe,
  glossary: FileText,
  relationships: Network,
  timeline: Calendar,
  foreshadowings: Bookmark,
  imageBoard: Image,
};

const SHORT_LABEL: Record<DockableTool | 'imageBoard', string> = {
  worldSettings: '世界観',
  glossary: '用語',
  relationships: '相関図',
  timeline: '年表',
  foreshadowings: '伏線',
  imageBoard: 'イメージ',
};

function count(tool: DockableTool | 'imageBoard', p: Project | null): number {
  if (!p) return 0;
  switch (tool) {
    case 'worldSettings': return p.worldSettings?.length ?? 0;
    case 'glossary': return p.glossary?.length ?? 0;
    case 'relationships': return p.relationships?.length ?? 0;
    case 'timeline': return p.timeline?.length ?? 0;
    case 'foreshadowings': return p.foreshadowings?.length ?? 0;
    case 'imageBoard': return p.imageBoard?.length ?? 0;
  }
}

const WIDE_KEY = 'shelf-dock-wide';

/**
 * 新UIの資料棚。作品の設定（世界観・用語・相関図・年表・伏線）を、
 * 作業画面を隠さずに左側へ並べて開く。広い画面（lg 以上）でだけ表示し、
 * 狭い画面では道具は従来どおりモーダルで開く。
 */
interface ShelfDockProps {
  /** 資料を開いた・閉じたとき。広さを空けるため右パネルを畳むのに使う */
  onOpenChange?: (open: boolean) => void;
}

export const ShelfDock: React.FC<ShelfDockProps> = ({ onOpenChange }) => {
  const { currentProject } = useProject();
  const [open, setOpen] = useState<DockableTool | null>(null);
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(() => {
    try { return localStorage.getItem(WIDE_KEY) === 'true'; } catch { return false; }
  });
  const flags = getAllFeatureFlags();

  useEffect(() => {
    const handler = (e: Event) => {
      const tool = (e as CustomEvent<DockableTool>).detail;
      setOpen(prev => (prev === tool ? prev : tool));
    };
    window.addEventListener(OPEN_SHELF_EVENT, handler);
    return () => window.removeEventListener(OPEN_SHELF_EVENT, handler);
  }, []);

  const isOpen = open !== null;
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => {
    onOpenChangeRef.current?.(isOpen);
  }, [isOpen]);

  const toggleWide = () => {
    setWide(w => {
      try { localStorage.setItem(WIDE_KEY, String(!w)); } catch { /* 保存できなくても切り替える */ }
      return !w;
    });
  };

  const items: (DockableTool | 'imageBoard')[] = [...DOCKABLE_TOOLS, 'imageBoard'];
  const visible = items.filter(t => {
    const f = TOOLS[t as ToolId].feature;
    return !f || flags[f] !== false;
  });
  const close = () => setOpen(null);

  return (
    <aside
      className="hidden lg:flex sticky top-0 h-screen flex-none z-20 border-r border-usuzumi-200 dark:border-usuzumi-700 bg-white/90 dark:bg-sumi-800/95 backdrop-blur"
      aria-label="資料棚"
    >
      <nav className="w-[72px] flex-none flex flex-col items-stretch gap-1 py-3 px-1.5 overflow-y-auto" aria-label="資料の一覧">
        <p className="text-[11px] text-center text-sumi-500 dark:text-usuzumi-400 font-bold mb-1 font-['Noto_Sans_JP']">資料棚</p>
        {visible.map(tool => {
          const Icon = ICONS[tool];
          const reason = lockReason(tool as ToolId, currentProject);
          const n = count(tool, currentProject);
          const warn = tool === 'foreshadowings' && currentProject ? unplannedForeshadowings(currentProject).length : 0;
          const isOn = open === tool;
          return (
            <button
              key={tool}
              type="button"
              onClick={() => {
                if (reason) return;
                if (tool === 'imageBoard') requestOpenTool('imageBoard');
                else setOpen(isOn ? null : tool);
              }}
              aria-pressed={isOn}
              aria-disabled={!!reason}
              title={reason ?? `${TOOLS[tool as ToolId].label}（${n}件）`}
              className={`relative flex flex-col items-center gap-0.5 py-2 rounded-lg text-[11px] font-['Noto_Sans_JP'] focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500 ${isOn
                ? 'bg-ai-600 text-white'
                : reason
                  ? 'text-sumi-400 dark:text-usuzumi-500 cursor-not-allowed'
                  : 'text-sumi-700 dark:text-usuzumi-200 hover:bg-ai-50 dark:hover:bg-usuzumi-700'
                }`}
            >
              <Icon className="h-5 w-5" />
              <span>{SHORT_LABEL[tool]}</span>
              <span className={`text-[10px] ${isOn ? 'text-ai-100' : 'text-sumi-400 dark:text-usuzumi-400'}`}>{n}</span>
              {warn > 0 && (
                <span className="absolute top-1 right-1.5 rounded-full bg-red-600 text-white text-[10px] leading-4 px-1" title="回収章が未定の伏線">
                  {warn}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div
        className={`relative h-full overflow-hidden transition-[width] duration-200 ${open ? (wide ? 'w-[min(60vw,960px)] border-l' : 'w-[min(42vw,580px)] border-l') : 'w-0'} border-usuzumi-200 dark:border-usuzumi-700`}
      >
        <div ref={setDockEl} className="h-full" />
        {open && (
          <button
            type="button"
            onClick={toggleWide}
            className="absolute bottom-3 right-3 z-10 p-2 rounded-full bg-white dark:bg-sumi-700 shadow border border-usuzumi-200 dark:border-usuzumi-600 text-sumi-600 dark:text-usuzumi-200 hover:bg-usuzumi-50"
            title={wide ? '幅を狭める' : '幅を広げる'}
            aria-label={wide ? '資料の幅を狭める' : '資料の幅を広げる'}
          >
            {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        )}
      </div>

      <ModalDockContext.Provider value={dockEl}>
        <WorldSettingsManager docked isOpen={open === 'worldSettings'} onClose={close} />
        <GlossaryManager docked isOpen={open === 'glossary'} onClose={close} />
        <RelationshipDiagram docked isOpen={open === 'relationships'} onClose={close} />
        <TimelineViewer docked isOpen={open === 'timeline'} onClose={close} />
        <ForeshadowingTracker docked isOpen={open === 'foreshadowings'} onClose={close} />
      </ModalDockContext.Provider>
    </aside>
  );
};
