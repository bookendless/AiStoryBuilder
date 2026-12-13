import React, { useEffect, useState } from 'react';
import { Globe, FileText, Network, Calendar, Bookmark, Image, Maximize2, Minimize2, Users, X, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import type { Step } from '../../types/common';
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
  characters: Users,
  worldSettings: Globe,
  glossary: FileText,
  relationships: Network,
  timeline: Calendar,
  foreshadowings: Bookmark,
  imageBoard: Image,
};

const SHORT_LABEL: Record<DockableTool | 'imageBoard', string> = {
  characters: '人物',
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
    case 'characters': return p.characters.length;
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
  /** 人物パネルの「キャラクターの駅で編集」から駅を移る */
  onStepChange: (step: Step) => void;
}

export const ShelfDock: React.FC<ShelfDockProps> = ({ onOpenChange, onStepChange }) => {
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
        <div ref={setDockEl} className="h-full">
          {open === 'characters' && (
            <CharacterShelf
              onClose={close}
              onEdit={() => {
                close();
                onStepChange('character');
              }}
            />
          )}
        </div>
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

/** 人物の資料。編集はキャラクターの駅で行い、ここでは書きながら見返すための要約だけを出す */
const CharacterShelf: React.FC<{ onClose: () => void; onEdit: () => void }> = ({ onClose, onEdit }) => {
  const { currentProject } = useProject();
  const characters = currentProject?.characters ?? [];
  const [expanded, setExpanded] = useState<string | null>(null);

  const field = (label: string, value?: string) =>
    value?.trim() ? (
      <div>
        <dt className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{label}</dt>
        <dd className="text-sm text-gray-800 dark:text-gray-100 whitespace-pre-wrap">{value}</dd>
      </div>
    ) : null;

  return (
    <section className="h-full min-h-0 flex flex-col bg-white dark:bg-sumi-800 font-['Noto_Sans_JP']" aria-labelledby="character-shelf-title">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-usuzumi-200 dark:border-usuzumi-700 shrink-0">
        <h2 id="character-shelf-title" className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
          <Users className="h-5 w-5 text-pink-500" aria-hidden="true" />
          人物
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-ai-700 dark:text-ai-300 hover:bg-ai-50 dark:hover:bg-gray-700"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            キャラクターの駅で編集
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
            aria-label="閉じる"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {characters.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 p-2">
            まだ人物がいません。キャラクターの駅で作ると、ここで見返せます。
          </p>
        ) : (
          characters.map(c => {
            const isOpen = expanded === c.id;
            return (
              <div key={c.id} className="rounded-lg border border-gray-200 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : c.id)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center gap-3 p-2.5 text-left"
                >
                  {c.image ? (
                    <img src={c.image} alt="" className="flex-none w-10 h-10 rounded-full object-cover" />
                  ) : (
                    <span className="flex-none w-10 h-10 rounded-full bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-200 grid place-items-center font-bold">
                      {(c.name || '？').slice(0, 1)}
                    </span>
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-gray-900 dark:text-white truncate">{c.name || '名前なし'}</span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{c.role}</span>
                  </span>
                  {isOpen ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
                </button>
                {isOpen && (
                  <dl className="px-3 pb-3 space-y-2">
                    {field('口調', c.speechStyle)}
                    {field('性格', c.personality)}
                    {field('外見', c.appearance)}
                    {field('背景', c.background)}
                    {field('補記', c.notes)}
                  </dl>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
