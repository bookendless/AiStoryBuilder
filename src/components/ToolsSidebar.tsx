import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Image,
  FileText,
  Network,
  Calendar,
  MessageSquare,
  Globe,
  Bookmark,
  TrendingUp,
  Sparkles,
  Wrench,
  HelpCircle,
  Settings,
  ShieldCheck,
  FlaskConical,
  Gauge,
} from 'lucide-react';
import { getAllFeatureFlags, setFeatureEnabled, FEATURE_LABELS, FeatureKey } from '../constants/features';
import { useProject } from '../contexts/useProject';
import { Step } from '../App';
import { ImageBoard } from './ImageBoard';
import { GlossaryManager } from './tools/GlossaryManager';
import { RelationshipDiagram } from './tools/RelationshipDiagram';
import { TimelineViewer } from './tools/TimelineViewer';
import { ChatAssistant } from './tools/ChatAssistant';
import { WorldSettingsManager } from './tools/WorldSettingsManager';
import { ForeshadowingTracker } from './tools/ForeshadowingTracker';
import { EmotionMapVisualizer } from './tools/EmotionMapVisualizer';
import { ConsistencyGuardPanel } from './tools/ConsistencyGuardPanel';
import { WhatIfLabPanel } from './tools/WhatIfLabPanel';
import { QualityMetricsPanel } from './tools/QualityMetricsPanel';
import { NarrativeStatePanel } from './tools/NarrativeStatePanel';
import { CharacterAssistantPanel } from './tools/CharacterAssistantPanel';
import { SynopsisAssistantPanel } from './tools/SynopsisAssistantPanel';
import { PlotStep1AssistantPanel } from './tools/PlotStep1AssistantPanel';
import { PlotStep2AssistantPanel } from './tools/PlotStep2AssistantPanel';
import { ChapterAssistantPanel } from './tools/ChapterAssistantPanel';
import { DraftAssistantPanel } from './tools/DraftAssistantPanel';
import { CharacterPossessionChat } from './tools/CharacterPossessionChat';
import { CharacterDiary } from './tools/CharacterDiary';
import { useNewUi } from '../constants/newUi';
import { ReadFailureBox } from './station/ReadFailureBox';
import { StationToolsPanel } from './station/StationToolsPanel';
import { OPEN_TOOL_EVENT, OPEN_NARRATIVE_EVENT, OpenToolDetail, ToolId, isDockable, canDock, requestOpenShelf } from './station/stationModel';
import { NudgeAction, visibleNudges, loadDismissed } from './station/nudges';
import { stationOfStep } from './station/stationModel';
import {
  CompanionRail,
  CompanionHeader,
  SelectionBar,
  SelectionInspector,
  PendingTray,
} from './station/CompanionPanel';
import { useProjectPending, quickAsksFor, describeSituation } from './station/companionModel';
import {
  COMPANION_EVENT,
  CompanionMode,
  CompanionRequest,
  clearStationSelection,
  getStationSelection,
  useStationSelection,
} from './station/selection';

// ツールボタンコンポーネント（メモ化）
interface ToolButtonProps {
  tool: {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
  };
  isDisabled: boolean;
  isCollapsed: boolean;
  onClick: () => void;
}

const ToolButton = React.memo<ToolButtonProps>(({ tool, isDisabled, isCollapsed, onClick }) => {
  const Icon = tool.icon;

  return (
    <button
      onClick={onClick}
      disabled={isDisabled}
      className={`w-full flex items-center rounded-lg transition-all duration-200 group focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${isCollapsed
        ? 'justify-center px-2 py-3'
        : 'space-x-3 px-4 py-3 text-left'
        } ${isDisabled
          ? 'opacity-50 cursor-not-allowed'
          : tool.color
        }`}
      role="listitem"
      aria-label={tool.label}
      title={isDisabled ? 'プロジェクトが必要です' : tool.label}
    >
      <div className="relative flex-shrink-0">
        <Icon className="h-5 w-5" />
      </div>
      {!isCollapsed && (
        <span className="font-medium font-['Noto_Sans_JP'] flex-1">
          {tool.label}
        </span>
      )}
    </button>
  );
}, (prevProps, nextProps) => {
  // カスタム比較関数：ツールの状態が変更された場合のみ再レンダリング
  return (
    prevProps.tool.id === nextProps.tool.id &&
    prevProps.isDisabled === nextProps.isDisabled &&
    prevProps.isCollapsed === nextProps.isCollapsed
  );
});

ToolButton.displayName = 'ToolButton';

const MEMO_TABS = [
  { id: 'ideas', label: '1' },
  { id: 'tasks', label: '2' },
  { id: 'notes', label: '3' },
] as const;

type MemoTabId = (typeof MEMO_TABS)[number]['id'];

interface ToolsSidebarProps {
  className?: string;
  isCollapsed?: boolean;
  onCollapseChange?: (isCollapsed: boolean) => void;
  currentStep?: Step;
  /** 付箋の「分析の駅へ」などで駅を移る */
  onStepChange?: (step: Step) => void;
  /**
   * 路線図の点検などから送られる「道具を開いて」を受け取るか。
   * モバイルではこのサイドバーが2つ同時にマウントされるため、1つだけ true にする。
   */
  listenToolEvents?: boolean;
}

export const ToolsSidebar: React.FC<ToolsSidebarProps> = ({ className = '', isCollapsed: externalIsCollapsed, onCollapseChange, currentStep = 'home', listenToolEvents = false, onStepChange }) => {
  const [newUi, setNewUi] = useNewUi();
  const { currentProject } = useProject();
  const [internalIsCollapsed, setInternalIsCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'assist' | 'tools'>('assist');

  // ツール状態
  const [showImageBoard, setShowImageBoard] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [showRelationships, setShowRelationships] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showWorldSettings, setShowWorldSettings] = useState(false);
  const [showForeshadowings, setShowForeshadowings] = useState(false);
  const [showEmotionMap, setShowEmotionMap] = useState(false);
  const [showConsistencyGuard, setShowConsistencyGuard] = useState(false);
  // 物語状態は草案ステップの支援タブから開く。null は閉じた状態
  const [narrativeChapterId, setNarrativeChapterId] = useState<string | null>(null);
  const [showWhatIfLab, setShowWhatIfLab] = useState(false);
  const [showQualityMetrics, setShowQualityMetrics] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showFeatureSettings, setShowFeatureSettings] = useState(false);
  const [featureFlags, setFeatureFlags] = useState(getAllFeatureFlags);
  // 新UIで人物を選んで開く道具（旧UIではキャラクター画面から開く）
  const [possessionCharacterId, setPossessionCharacterId] = useState<string | null>(null);
  const [diaryCharacterId, setDiaryCharacterId] = useState<string | null>(null);

  const TOOL_FEATURE_MAP: Partial<Record<string, FeatureKey>> = {
    imageBoard: 'IMAGE_BOARD',
    glossary: 'GLOSSARY',
    relationships: 'RELATIONSHIPS',
    timeline: 'TIMELINE',
    worldSettings: 'WORLD_SETTINGS',
    foreshadowings: 'FORESHADOWINGS',
    emotionMap: 'EMOTION_MAP',
    consistencyGuard: 'CONSISTENCY_GUARD',
    whatIfLab: 'WHAT_IF_LAB',
  };

  // メモ状態
  const [activeMemoTab, setActiveMemoTab] = useState<MemoTabId>('ideas');
  const memoDefaults = useMemo(
    () =>
      MEMO_TABS.reduce<Record<MemoTabId, string>>((acc, tab) => {
        acc[tab.id] = '';
        return acc;
      }, { ideas: '', tasks: '', notes: '' }),
    []
  );
  const [memoTexts, setMemoTexts] = useState<Record<MemoTabId, string>>(memoDefaults);
  const memoStorageKey = currentProject ? `toolsSidebarMemo:${currentProject.id}` : 'toolsSidebarMemo:global';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedMemo = localStorage.getItem(memoStorageKey);
      if (savedMemo) {
        const parsed = JSON.parse(savedMemo) as Partial<Record<MemoTabId, string>>;
        setMemoTexts({ ...memoDefaults, ...parsed });
      } else {
        setMemoTexts(memoDefaults);
      }
    } catch (error) {
      console.error('メモ読み込みエラー:', error);
      setMemoTexts(memoDefaults);
    }
  }, [memoStorageKey, memoDefaults]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(memoStorageKey, JSON.stringify(memoTexts));
    } catch (error) {
      console.error('メモ保存エラー:', error);
    }
  }, [memoStorageKey, memoTexts]);

  const handleMemoChange = (value: string) => {
    setMemoTexts((prev) => ({
      ...prev,
      [activeMemoTab]: value,
    }));
  };

  // 外部から状態が渡されている場合はそれを使用、そうでなければ内部状態を使用
  const isCollapsed = externalIsCollapsed !== undefined ? externalIsCollapsed : internalIsCollapsed;

  const handleToggleCollapse = () => {
    const newState = !isCollapsed;
    if (externalIsCollapsed === undefined) {
      setInternalIsCollapsed(newState);
    }
    onCollapseChange?.(newState);
  };

  const tools = [
    {
      id: 'imageBoard',
      label: 'イメージボード',
      icon: Image,
      onClick: () => setShowImageBoard(true),
      color: 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20',
      available: !!currentProject,
    },
    {
      id: 'glossary',
      label: '用語集',
      icon: FileText,
      onClick: () => setShowGlossary(true),
      color: 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20',
      available: !!currentProject,
    },
    {
      id: 'relationships',
      label: '相関図',
      icon: Network,
      onClick: () => setShowRelationships(true),
      color: 'text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-900/20',
      available: !!currentProject,
    },
    {
      id: 'timeline',
      label: 'タイムライン',
      icon: Calendar,
      onClick: () => setShowTimeline(true),
      color: 'text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20',
      available: !!currentProject,
    },
    {
      id: 'worldSettings',
      label: '世界観',
      icon: Globe,
      onClick: () => setShowWorldSettings(true),
      color: 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20',
      available: !!currentProject,
    },
    {
      id: 'foreshadowings',
      label: '伏線トラッカー',
      icon: Bookmark,
      onClick: () => setShowForeshadowings(true),
      color: 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20',
      available: !!currentProject,
    },
    {
      id: 'emotionMap',
      label: '感情マップ',
      icon: TrendingUp,
      onClick: () => setShowEmotionMap(true),
      color: 'text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-900/20',
      available: !!currentProject,
    },
    {
      id: 'consistencyGuard',
      label: '整合性ガード',
      icon: ShieldCheck,
      onClick: () => setShowConsistencyGuard(true),
      color: 'text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-900/20',
      available: !!currentProject,
    },
    {
      id: 'whatIfLab',
      label: '平行世界ラボ',
      icon: FlaskConical,
      onClick: () => setShowWhatIfLab(true),
      color: 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20',
      available: !!currentProject,
    },
    {
      id: 'qualityMetrics',
      label: '品質メトリクス',
      icon: Gauge,
      onClick: () => setShowQualityMetrics(true),
      color: 'text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20',
      available: !!currentProject,
    },
  ];

  const openTool = (tool: ToolId, characterId?: string) => {
    // 新UIの広い画面では、資料は資料棚に並べて開く
    if (newUi && isDockable(tool) && canDock()) {
      requestOpenShelf(tool);
      return;
    }
    switch (tool) {
      case 'imageBoard': setShowImageBoard(true); break;
      case 'worldSettings': setShowWorldSettings(true); break;
      case 'glossary': setShowGlossary(true); break;
      case 'relationships': setShowRelationships(true); break;
      case 'timeline': setShowTimeline(true); break;
      case 'foreshadowings': setShowForeshadowings(true); break;
      case 'emotionMap': setShowEmotionMap(true); break;
      case 'consistencyGuard': setShowConsistencyGuard(true); break;
      case 'qualityMetrics': setShowQualityMetrics(true); break;
      case 'whatIfLab': setShowWhatIfLab(true); break;
      case 'chat': setShowChat(true); break;
      case 'possessionChat': if (characterId) setPossessionCharacterId(characterId); break;
      case 'characterDiary': if (characterId) setDiaryCharacterId(characterId); break;
      case 'characters': requestOpenShelf('characters'); break;
    }
  };
  const openToolRef = React.useRef(openTool);
  openToolRef.current = openTool;

  useEffect(() => {
    if (!listenToolEvents) return;
    const handler = (e: Event) => {
      const d = (e as CustomEvent<OpenToolDetail>).detail;
      if (typeof d === 'string') openToolRef.current(d);
      else openToolRef.current(d.tool, d.characterId);
    };
    window.addEventListener(OPEN_TOOL_EVENT, handler);
    return () => window.removeEventListener(OPEN_TOOL_EVENT, handler);
  }, [listenToolEvents]);

  // ---- 新UIの相棒パネル ----
  const [companionMode, setCompanionModeState] = useState<CompanionMode>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('companion-mode') : null;
    return saved === 'sel' || saved === 'ai' || saved === 'memo' ? saved : 'next';
  });
  const setCompanionMode = (mode: CompanionMode) => {
    setCompanionModeState(mode);
    try { localStorage.setItem('companion-mode', mode); } catch { /* 保存できなくても切り替える */ }
  };
  const [ask, setAsk] = useState<{ id: number; text: string } | null>(null);
  const selection = useStationSelection();
  const pendingCount = useProjectPending().length;
  const companionStation = stationOfStep(currentStep);
  const nudgeCount = newUi && companionStation && currentProject
    ? visibleNudges(companionStation.key, currentProject, loadDismissed(currentProject.id)).length
    : 0;

  // 駅や作品が変わったら、選択を外す
  useEffect(() => {
    if (listenToolEvents) clearStationSelection();
  }, [currentStep, currentProject?.id, listenToolEvents]);

  useEffect(() => {
    if (!listenToolEvents) return;
    const handler = (e: Event) => setNarrativeChapterId((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_NARRATIVE_EVENT, handler);
    return () => window.removeEventListener(OPEN_NARRATIVE_EVENT, handler);
  }, [listenToolEvents]);

  useEffect(() => {
    if (!listenToolEvents) return;
    const handler = (e: Event) => setDiaryCharacterId((e as CustomEvent<string>).detail);
    window.addEventListener('station:open-diary', handler);
    return () => window.removeEventListener('station:open-diary', handler);
  }, [listenToolEvents]);

  // 外から表示を切り替える（「人物に聞く」など）
  const companionReqRef = React.useRef<(req: CompanionRequest) => void>(() => {});
  companionReqRef.current = (req: CompanionRequest) => {
    setCompanionMode(req.mode);
    if (req.ask) setAsk({ id: Date.now(), text: req.ask });
    if (isCollapsed) handleToggleCollapse();
  };
  useEffect(() => {
    if (!listenToolEvents) return;
    const handler = (e: Event) => companionReqRef.current((e as CustomEvent<CompanionRequest>).detail);
    window.addEventListener(COMPANION_EVENT, handler);
    return () => window.removeEventListener(COMPANION_EVENT, handler);
  }, [listenToolEvents]);

  // Esc で選択を外す（ダイアログが開いているときは、そちらを閉じるのに任せる）
  useEffect(() => {
    if (!listenToolEvents || !newUi) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !getStationSelection()) return;
      // 開いているダイアログがあれば、Esc はそちらを閉じるためのもの（隠れたドロワーは数えない）
      const openDialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).some(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && getComputedStyle(el).visibility !== 'hidden';
      });
      if (openDialog) return;
      clearStationSelection();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [listenToolEvents, newUi]);

  // メモ：作品全体（旧タブ1）、駅ごと、旧タブ2・3
  const [memoTab, setMemoTab] = useState<string>('ideas');
  const [stationMemos, setStationMemos] = useState<Record<string, string>>({});
  const stationMemoStorage = (id: string) => `${memoStorageKey}:${id}`;
  const memoValue = (id: string): string => {
    if (id === 'ideas' || id === 'tasks' || id === 'notes') return memoTexts[id] ?? '';
    if (stationMemos[id] !== undefined) return stationMemos[id];
    try { return localStorage.getItem(stationMemoStorage(id)) ?? ''; } catch { return ''; }
  };
  const setMemoValue = (id: string, value: string) => {
    if (id === 'ideas' || id === 'tasks' || id === 'notes') {
      setMemoTexts(prev => ({ ...prev, [id]: value }));
      return;
    }
    setStationMemos(prev => ({ ...prev, [id]: value }));
    try { localStorage.setItem(stationMemoStorage(id), value); } catch { /* 保存できなくても入力は続ける */ }
  };
  useEffect(() => {
    setStationMemos({});
    if (memoTab.startsWith('station:')) setMemoTab('ideas');
    // 駅や作品が変わったら、駅のメモは読み直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep, memoStorageKey]);

  // 畳んだときに付箋の数だけ知らせる
  const collapsedStation = stationOfStep(currentStep);
  const collapsedNudgeCount = newUi && isCollapsed && collapsedStation && currentProject
    ? visibleNudges(collapsedStation.key, currentProject, loadDismissed(currentProject.id)).length
    : 0;

  const renderAssistContent = () => {
    switch (currentStep) {
      case 'character':
        return <CharacterAssistantPanel />;
      case 'synopsis':
        return <SynopsisAssistantPanel />;
      case 'plot1':
        return <PlotStep1AssistantPanel />;
      case 'plot2':
        return <PlotStep2AssistantPanel />;
      case 'chapter':
        return <ChapterAssistantPanel />;
      case 'draft':
        return <DraftAssistantPanel onOpenNarrativeState={setNarrativeChapterId} />;
      case 'home':
        return (
          <div className="p-4 text-center text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
            <p className="text-sm">プロジェクトを選択して<br />作業を開始しましょう</p>
          </div>
        );
      case 'review':
        return (
          <div className="p-4 text-center text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
            <HelpCircle className="h-8 w-8 mx-auto mb-2 text-indigo-400" />
            <p className="text-sm">メイン画面のAIアシストを<br />ご利用ください</p>
          </div>
        );
      default:
        return (
          <div className="p-4 text-center text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
            <HelpCircle className="h-8 w-8 mx-auto mb-2 text-indigo-400" />
            <p className="text-sm">このステップのAI支援機能は<br />ありません</p>
          </div>
        );
    }
  };

  const modals = (
    <>
      {/* モーダル群 */}
      {/* 常時マウント: 草案サイドバーが外れても（折りたたみ・ステップ移動）解析と確認画面を保持するため */}
      <NarrativeStatePanel
        isOpen={narrativeChapterId !== null}
        initialChapterId={narrativeChapterId ?? undefined}
        onClose={() => setNarrativeChapterId(null)}
      />
      <ImageBoard
        isOpen={showImageBoard}
        onClose={() => setShowImageBoard(false)}
      />

      <GlossaryManager
        isOpen={showGlossary}
        onClose={() => setShowGlossary(false)}
      />

      <RelationshipDiagram
        isOpen={showRelationships}
        onClose={() => setShowRelationships(false)}
      />

      <TimelineViewer
        isOpen={showTimeline}
        onClose={() => setShowTimeline(false)}
      />

      <WorldSettingsManager
        isOpen={showWorldSettings}
        onClose={() => setShowWorldSettings(false)}
      />

      {/* 常時マウント: AI生成中にモーダルを閉じても結果（提案・整合性・強化・回収）を保持するため、
          条件レンダーで都度アンマウントせず、isOpen で表示制御する */}
      <ForeshadowingTracker
        isOpen={showForeshadowings}
        onClose={() => setShowForeshadowings(false)}
      />


      <EmotionMapVisualizer
        isOpen={showEmotionMap}
        onClose={() => setShowEmotionMap(false)}
      />

      <ConsistencyGuardPanel
        isOpen={showConsistencyGuard}
        onClose={() => setShowConsistencyGuard(false)}
      />

      <WhatIfLabPanel
        isOpen={showWhatIfLab}
        onClose={() => setShowWhatIfLab(false)}
      />

      <QualityMetricsPanel
        isOpen={showQualityMetrics}
        onClose={() => setShowQualityMetrics(false)}
      />

      <ChatAssistant
        isOpen={showChat}
        onClose={() => setShowChat(false)}
      />

      {possessionCharacterId && (
        <CharacterPossessionChat
          isOpen
          characterId={possessionCharacterId}
          onClose={() => setPossessionCharacterId(null)}
        />
      )}
      {diaryCharacterId && (
        <CharacterDiary
          isOpen
          characterId={diaryCharacterId}
          onClose={() => setDiaryCharacterId(null)}
          onRequestReopen={setDiaryCharacterId}
        />
      )}
    </>
  );

  if (newUi) {
    const station = stationOfStep(currentStep);
    const projectId = currentProject?.id;
    const draftChapterId = projectId && currentStep === 'draft' ? sessionStorage.getItem(`draftSelectedChapter_${projectId}`) : null;
    const draftChapterTitle = draftChapterId ? currentProject?.chapters.find(c => c.id === draftChapterId)?.title : undefined;
    const pick = (mode: CompanionMode) => {
      if (!isCollapsed && mode === companionMode) {
        handleToggleCollapse();
        return;
      }
      setCompanionMode(mode);
      if (isCollapsed) handleToggleCollapse();
    };
    const stationMemoKey = station ? `station:${station.key}` : null;
    return (
      <>
        <aside
          className={`bg-white dark:bg-gray-800 transition-all duration-300 z-30 ${className.includes('static') || className.includes('relative') ? '' : 'fixed right-0 top-0 h-full shadow-lg border-l border-gray-200 dark:border-gray-700'
            } ${className} ${isCollapsed ? 'w-12' : 'w-[22rem]'}`}
          role="complementary"
          aria-label="相棒パネル"
        >
          <div className="h-full flex">
            {!isCollapsed && (
              <div className="flex-1 min-w-0 flex flex-col">
                <CompanionHeader mode={companionMode} station={station} />
                <SelectionBar station={station} />
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
                  {companionMode === 'next' && (
                    <>
                      <div className="px-3 pt-3"><PendingTray /></div>
                      <StationToolsPanel
                        currentStep={currentStep}
                        assistContent={currentStep === 'draft' || currentStep === 'chapter' || currentStep === 'plot2' || currentStep === 'synopsis' || currentStep === 'character' || currentStep === 'plot1' || currentStep === 'review' || currentStep === 'export' ? null : renderAssistContent()}
                        featureFlags={featureFlags}
                        onOpenTool={openTool}
                        onNudgeAction={(action: NudgeAction) => {
                          if (action.kind === 'tool') openTool(action.tool);
                          else if (action.kind === 'narrative') setNarrativeChapterId(action.chapterId);
                          else onStepChange?.(action.step);
                        }}
                      />
                      <ReadFailureBox />
                    </>
                  )}
                  {companionMode === 'sel' && (
                    <SelectionInspector
                      station={station}
                      onOpenCharacterTool={(tool, id) => openTool(tool, id)}
                      onAskAi={(text) => { setCompanionMode('ai'); setAsk({ id: Date.now(), text }); }}
                    />
                  )}
                  {companionMode === 'ai' && (
                    <ChatAssistant
                      inline
                      isOpen
                      onClose={() => setCompanionMode('next')}
                      situation={describeSituation(station, selection, currentProject, draftChapterTitle)}
                      quickAsks={quickAsksFor(station, selection, currentProject)}
                      ask={ask ?? undefined}
                      onAskConsumed={(id) => setAsk(cur => (cur?.id === id ? null : cur))}
                    />
                  )}
                  {companionMode === 'memo' && (
                    <div className="p-3 font-['Noto_Sans_JP']">
                      <div className="flex flex-wrap gap-1 mb-2" role="tablist" aria-label="メモの種類">
                        {([['ideas', '作品全体'], ...(stationMemoKey ? [[stationMemoKey, `${station?.label}の駅`]] : []), ...(['tasks', 'notes'] as const).filter(t => (memoTexts[t] ?? '').trim()).map(t => [t, t === 'tasks' ? '以前のメモ2' : '以前のメモ3'])] as [string, string][]).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={memoTab === id}
                            onClick={() => setMemoTab(id)}
                            className={`px-2.5 py-1 rounded-full text-xs border ${memoTab === id ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900 dark:border-white' : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300'}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        aria-label="メモ"
                        value={memoValue(memoTab)}
                        onChange={(e) => setMemoValue(memoTab, e.target.value)}
                        rows={12}
                        placeholder="アイデアや気づきを自由にメモ..."
                        className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:border-ai-500 focus:ring-2 focus:ring-ai-500 p-3 font-['Noto_Sans_JP']"
                      />
                      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">「作品全体」はどの駅でも同じメモ、駅のメモはその駅にいるときだけ出ます。</p>
                      <button
                        type="button"
                        onClick={() => setNewUi(false)}
                        className="mt-4 text-xs text-gray-500 dark:text-gray-400 underline hover:text-gray-700 dark:hover:text-gray-200"
                      >
                        旧UIに戻す
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            <CompanionRail
              mode={companionMode}
              open={!isCollapsed}
              nextCount={nudgeCount + pendingCount}
              onPick={pick}
              onToggle={handleToggleCollapse}
            />
          </div>
        </aside>
        {modals}
      </>
    );
  }

  return (
    <>
      <aside
        className={`bg-white dark:bg-gray-800 transition-all duration-300 z-30 ${className.includes('static') || className.includes('relative') ? '' : 'fixed right-0 top-0 h-full shadow-lg border-l border-gray-200 dark:border-gray-700'
          } ${className} ${isCollapsed ? 'w-16' : 'w-72'}`}
        role="complementary"
        aria-label="ツールサイドバー"
      >
        <div className="h-full flex flex-col">
          {/* ヘッダー & タブ切り替え */}
          <div className="flex flex-col border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <div className={`flex items-center ${isCollapsed ? 'justify-center p-4' : 'justify-between p-2'}`}>
              {!isCollapsed && newUi && (
                <p className="mx-3 flex-1 text-sm font-bold text-gray-700 dark:text-gray-200 font-['Noto_Sans_JP']">支援と道具</p>
              )}
              {!isCollapsed && !newUi && (
                <div className="flex p-1 bg-gray-200 dark:bg-gray-700 rounded-lg mx-2 flex-1">
                  <button
                    onClick={() => setActiveTab('assist')}
                    className={`flex-1 flex items-center justify-center space-x-2 py-1.5 rounded-md text-sm font-medium transition-all duration-200 font-['Noto_Sans_JP'] ${activeTab === 'assist'
                      ? 'bg-white dark:bg-gray-600 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                      }`}
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>支援</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('tools')}
                    className={`flex-1 flex items-center justify-center space-x-2 py-1.5 rounded-md text-sm font-medium transition-all duration-200 font-['Noto_Sans_JP'] ${activeTab === 'tools'
                      ? 'bg-white dark:bg-gray-600 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                      }`}
                  >
                    <Wrench className="h-4 w-4" />
                    <span>ツール</span>
                  </button>
                </div>
              )}

              <button
                onClick={handleToggleCollapse}
                className={`p-2 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${isCollapsed ? '' : 'mr-1'}`}
                aria-label={isCollapsed ? 'サイドバーを展開' : 'サイドバーを折りたたむ'}
              >
                {isCollapsed ? (
                  <ChevronLeft className="h-5 w-5 text-gray-600 dark:text-gray-400" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-gray-600 dark:text-gray-400" />
                )}
              </button>
            </div>
          </div>

          {/* コンテンツエリア */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            {isCollapsed ? (
              // 折りたたみ時のアイコン表示
              <div className="flex flex-col items-center py-4 space-y-4">
                {newUi ? (
                  // 新UIでは支援とツールが1枚なので、開くボタンも1つ
                  <button
                    onClick={handleToggleCollapse}
                    className="relative p-2 rounded-lg transition-colors bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-200 dark:hover:bg-indigo-900/50"
                    title="支援と道具を開く"
                    aria-label="支援と道具を開く"
                  >
                    <Sparkles className="h-6 w-6" />
                    {collapsedNudgeCount > 0 && (
                      <span className="absolute -top-1 -right-1 rounded-full bg-red-600 text-white text-[10px] leading-4 px-1" aria-label={`付箋${collapsedNudgeCount}件`}>
                        {collapsedNudgeCount}
                      </span>
                    )}
                  </button>
                ) : (
                <>
                <button
                  onClick={() => {
                    handleToggleCollapse();
                    setActiveTab('assist');
                  }}
                  className={`p-2 rounded-lg transition-colors ${activeTab === 'assist'
                    ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                  title="AI支援"
                >
                  <Sparkles className="h-6 w-6" />
                </button>
                <button
                  onClick={() => {
                    handleToggleCollapse();
                    setActiveTab('tools');
                  }}
                  className={`p-2 rounded-lg transition-colors ${activeTab === 'tools'
                    ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                  title="ツール"
                >
                  <Wrench className="h-6 w-6" />
                </button>
                </>
                )}
                <div className="w-8 h-px bg-gray-200 dark:bg-gray-700 my-2" />
                <button
                  onClick={() => setShowChat(true)}
                  className="p-2 rounded-lg text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20"
                  title="AIチャット"
                >
                  <MessageSquare className="h-6 w-6" />
                </button>
              </div>
            ) : (
              // 展開時のコンテンツ
              <>
                {newUi && (
                  <>
                    <StationToolsPanel
                      currentStep={currentStep}
                      assistContent={renderAssistContent()}
                      featureFlags={featureFlags}
                      onOpenTool={openTool}
                      onNudgeAction={(action: NudgeAction) => {
                        if (action.kind === 'tool') openTool(action.tool);
                        else if (action.kind === 'narrative') setNarrativeChapterId(action.chapterId);
                        else onStepChange?.(action.step);
                      }}
                    />
                    <div className="px-4 pb-4">
                      <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5 ml-1 font-['Noto_Sans_JP']" htmlFor="tools-sidebar-memo-new">
                        どこでも：クイックメモ
                      </label>
                      <textarea
                        id="tools-sidebar-memo-new"
                        value={memoTexts[activeMemoTab] ?? ''}
                        onChange={(event) => handleMemoChange(event.target.value)}
                        rows={4}
                        placeholder="アイデアや気づきを自由にメモ..."
                        className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 p-3 focus:outline-none focus:ring-2 focus:ring-purple-500 font-['Noto_Sans_JP'] resize-y"
                      />
                      <button
                        type="button"
                        onClick={() => setNewUi(false)}
                        className="mt-3 text-xs text-gray-500 dark:text-gray-400 underline hover:text-gray-700 dark:hover:text-gray-200 font-['Noto_Sans_JP']"
                      >
                        旧UIに戻す
                      </button>
                    </div>
                  </>
                )}

                {!newUi && activeTab === 'assist' && (
                  <div className="p-4 animate-fadeIn">
                    <div className="mb-4">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2 flex items-center">
                        <Sparkles className="h-4 w-4 mr-2 text-pink-500" />
                        ステップ支援
                      </h3>
                      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm min-h-[200px]">
                        {renderAssistContent()}
                      </div>
                    </div>
                  </div>
                )}

                {!newUi && activeTab === 'tools' && (
                  <div className="p-4 space-y-6 animate-fadeIn">
                    <div role="list" aria-label="ツール一覧" className="space-y-2">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP'] uppercase tracking-wider">
                          プロジェクトツール
                        </h3>
                        <button
                          onClick={() => setShowFeatureSettings(v => !v)}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                          title="表示するツールを設定"
                        >
                          <Settings className="h-3.5 w-3.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" />
                        </button>
                      </div>
                      {showFeatureSettings && (
                        <div className="mb-3 p-3 bg-gray-50 dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 space-y-2">
                          {(Object.keys(FEATURE_LABELS) as FeatureKey[]).map(key => (
                            <label key={key} className="flex items-center justify-between text-xs cursor-pointer">
                              <span className="text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">{FEATURE_LABELS[key]}</span>
                              <input
                                type="checkbox"
                                checked={featureFlags[key]}
                                onChange={(e) => {
                                  setFeatureEnabled(key, e.target.checked);
                                  setFeatureFlags(prev => ({ ...prev, [key]: e.target.checked }));
                                }}
                                className="rounded text-indigo-600 focus:ring-indigo-500"
                              />
                            </label>
                          ))}
                        </div>
                      )}
                      {tools.filter(t => !TOOL_FEATURE_MAP[t.id] || featureFlags[TOOL_FEATURE_MAP[t.id] as FeatureKey]).map((tool) => {
                        const isDisabled = !tool.available;
                        return (
                          <ToolButton
                            key={tool.id}
                            tool={tool}
                            isDisabled={isDisabled}
                            isCollapsed={isCollapsed}
                            onClick={tool.onClick}
                          />
                        );
                      })}
                    </div>

                    {/* メモエリア */}
                    <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
                      <div className="flex items-center justify-between mb-3">
                        <label className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP']" htmlFor="tools-sidebar-memo">
                          クイックメモ
                        </label>
                        <div role="tablist" aria-label="メモタブ" className="flex gap-1">
                          {MEMO_TABS.map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={activeMemoTab === tab.id}
                              onClick={() => setActiveMemoTab(tab.id)}
                              className={`px-2 py-1 rounded-md text-xs font-['Noto_Sans_JP'] transition-colors ${activeMemoTab === tab.id
                                ? 'bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-200'
                                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                                }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <textarea
                        id="tools-sidebar-memo"
                        aria-label="ツールメモ"
                        value={memoTexts[activeMemoTab] ?? ''}
                        onChange={(event) => handleMemoChange(event.target.value)}
                        rows={6}
                        placeholder="アイデアや気づきを自由にメモ..."
                        className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 p-3 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent font-['Noto_Sans_JP'] resize-y min-h-[120px]"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* フッター：チャット (展開時のみ詳細表示) */}
          {!isCollapsed && (
            <div className="p-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
              <button
                onClick={() => setShowChat(true)}
                className="w-full flex items-center space-x-3 px-4 py-3 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 text-white shadow-md hover:shadow-lg hover:scale-[1.02] transition-all duration-200 group"
                aria-label="AIアシスタント"
              >
                <MessageSquare className="h-5 w-5" />
                <div className="flex-1 text-left">
                  <span className="block text-sm font-bold font-['Noto_Sans_JP']">AIチャット相談</span>
                  <span className="block text-xs text-purple-100 font-['Noto_Sans_JP']">困ったらここで相談</span>
                </div>
              </button>
            </div>
          )}
        </div>
      </aside>

      {modals}
    </>
  );
};

