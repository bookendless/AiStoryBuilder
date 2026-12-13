import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { getChapterDetails as getChapterDetailsFn, type ChapterDetails } from '../../utils/chapterUtils';
import { Sparkles, ChevronDown, ChevronUp, FileText, Edit3, SlidersHorizontal, AlertTriangle } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useToast } from '../useToast';
import { useErrorHandler } from '../../hooks/useErrorHandler';
import { useAIProviderFallback } from '../../hooks/useAIProviderFallback';
import { AIProviderAlert } from '../common/AIProviderAlert';
import { categorizeError } from '../../utils/errorHandler';
import { useAILog } from '../common/hooks/useAILog';
import { AILogPanel } from '../common/AILogPanel';
import { AILoadingIndicator } from '../common/AILoadingIndicator';
import { useAIGeneration } from '../steps/draft/hooks/useAIGeneration';
import { updateDraft } from '../../services/draftSession';
import { useAllChaptersGeneration } from '../steps/draft/hooks/useAllChaptersGeneration';
// テキスト選択機能は削除
import { CustomPromptModal } from '../steps/draft/CustomPromptModal';
import { CritiqueSelectionModal } from '../steps/draft/CritiqueSelectionModal';
import { ImprovementLogModal } from '../steps/draft/ImprovementLogModal';
import { formatTimestamp } from '../steps/draft/utils';
import type { ImprovementLog, ChapterHistoryEntry, HistoryEntryType, WeaknessItem, ContextSettings } from '../steps/draft/types';
import { aiService } from '../../services/aiService';
import { databaseService } from '../../services/databaseService';
import { sanitizeInputForPrompt } from '../../utils/securityUtils';
import {
    formatRelationships,
    formatWorldSettings,
    formatGlossary,
    formatTimeline,
} from '../../services/context/formatProjectContext';
import { clampContextSections } from '../../services/context/clampContextSections';
import { getInputCharBudget } from '../../services/summarization/tokenBudget';
import { HISTORY_AUTO_SAVE_DELAY, HISTORY_MAX_ENTRIES, HISTORY_TYPE_LABELS, HISTORY_BADGE_CLASSES } from '../steps/draft/constants';
import { diffLines, type Change } from 'diff';
import { Save, RotateCcw, Trash2, Eye } from 'lucide-react';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { exportFile } from '../../utils/mobileExportUtils';
import { HistoryViewerModal } from '../steps/draft/HistoryViewerModal';
import { WritingStyleSettings } from '../steps/draft/WritingStyleSettings';
import { ContextSettingsModal } from '../steps/draft/ContextSettingsModal';
import { NarrativeStatusSection } from './narrative/NarrativeStatusSection';
import { useDraftResult, setDraftReviewAutoOpen } from '../steps/draft/hooks/useDraftResult';
import { usePendingResult } from '../../contexts/usePendingResult';
import { useProject as useProjectForBulk } from '../../contexts/useProject';
import {
    DRAFT_COMMAND_EVENT,
    DraftCommand,
    buildRewritePrompt,
    getBulkProgress,
    setBulkProgress,
} from '../station/draftCommands';

const DEFAULT_CONTEXT_SETTINGS: ContextSettings = { glossary: true, relationships: true, worldSettings: true, timeline: false };

interface DraftAssistantPanelProps {
    /** 物語状態モーダルを指定の章で開く（モーダル本体は解析継続のため ToolsSidebar に常駐） */
    onOpenNarrativeState?: (chapterId: string) => void;
    /** 'tabs' は新UIの執筆の駅用。機能ごとのタブに分け、開いたタブだけを見せる */
    layout?: 'stack' | 'tabs';
}

type PanelTab = 'style' | 'generate' | 'finish' | 'narrative' | 'history' | 'logs';
const SECTION_TAB: Record<string, PanelTab> = {
    style: 'style', generate: 'generate', improve: 'finish', individual: 'finish',
    narrative: 'narrative', history: 'history', logs: 'logs',
};

export const DraftAssistantPanel: React.FC<DraftAssistantPanelProps> = ({ onOpenNarrativeState, layout = 'stack' }) => {
    const { currentProject, updateProject } = useProject();
    const { settings, isConfigured, updateSettings } = useAI();
    const { showSuccess, showWarning, showError } = useToast();
    const { handleError } = useErrorHandler();

    // AIプロバイダー障害時のフォールバック制御
    const { fallbackState, handleAIError, dismissError, retryFallback } = useAIProviderFallback(
        { provider: settings.provider, localEndpoint: settings.localEndpoint },
        () => { updateSettings({ provider: 'local', model: 'local-model' }); }
    );

    // 章選択状態（パネル内で管理）
    // sessionStorageから初期値を読み込む
    const [selectedChapterId, setSelectedChapterId] = useState<string | null>(() => {
        if (!currentProject) return null;
        const savedChapterId = sessionStorage.getItem(`draftSelectedChapter_${currentProject.id}`);
        if (savedChapterId && currentProject.chapters.some(c => c.id === savedChapterId)) {
            return savedChapterId;
        }
        return null;
    });

    // 執筆の駅からの頼みごとで作業中の章（この間は外からの章切り替えを受け付けない）
    const chapterLockRef = useRef<string | null>(null);

    // 折りたたみ状態
    const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['generate', 'narrative', 'improve']));
    const tabbed = layout === 'tabs';
    const [activeTab, setActiveTab] = useState<PanelTab | null>(null);
    // タブ表示では開いたタブの節だけを出し、節の中身は常に開いておく
    const isShown = (id: string) => !tabbed || activeTab === SECTION_TAB[id];
    const isOpen = (id: string) => tabbed || expandedSections.has(id);

    // カスタムプロンプト状態
    const [customPrompt, setCustomPrompt] = useState('');
    const [useCustomPrompt, setUseCustomPrompt] = useState(false);
    const [showCustomPromptModal, setShowCustomPromptModal] = useState(false);

    // 改善ログモーダル状態
    const [isImprovementLogModalOpen, setIsImprovementLogModalOpen] = useState(false);
    const [selectedImprovementLogId, setSelectedImprovementLogId] = useState<string | null>(null);
    const [improvementLogs, setImprovementLogs] = useState<Record<string, ImprovementLog[]>>({});

    // コンテキスト設定状態
    const [contextSettings, setContextSettings] = useState<ContextSettings>(DEFAULT_CONTEXT_SETTINGS);
    const [showContextSettingsModal, setShowContextSettingsModal] = useState(false);

    // 弱点特定モーダル状態
    const [showCritiqueModal, setShowCritiqueModal] = useState(false);
    const [critiqueWeaknesses, setCritiqueWeaknesses] = useState<WeaknessItem[]>([]);
    const [critiqueSummary, setCritiqueSummary] = useState('');
    const [rawCritique, setRawCritique] = useState('');

    // 履歴管理状態
    const [chapterHistories, setChapterHistories] = useState<Record<string, ChapterHistoryEntry[]>>({});
    const [selectedHistoryEntryId, setSelectedHistoryEntryId] = useState<string | null>(null);
    const [viewingHistoryEntry, setViewingHistoryEntry] = useState<ChapterHistoryEntry | null>(null);
    const [viewingHistoryIndex, setViewingHistoryIndex] = useState<number | null>(null);
    const lastSnapshotContentRef = useRef<string>('');
    const historyLoadedChaptersRef = useRef<Set<string>>(new Set());

    // テキスト選択機能は削除

    // 章草案の状態管理（簡易版）- draftのuseMemoより前に宣言する必要がある
    const chapterDrafts = useMemo(() => Object.fromEntries((currentProject?.chapters ?? []).map(c => [c.id, c.draft ?? ''])), [currentProject]);
    const setChapterDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>> = useCallback(action => {
        if (!currentProject) return;
        void updateProject(latest => {
            const previous = Object.fromEntries(latest.chapters.map(c => [c.id, c.draft ?? '']));
            const next = typeof action === 'function' ? action(previous) : action;
            return { chapters: latest.chapters.map(c => ({ ...c, draft: next[c.id] ?? c.draft })) };
        }, false, currentProject.id).catch(error => console.error('草案の更新に失敗しました', error));
    }, [currentProject, updateProject]);
    const [deletingHistoryEntryId, setDeletingHistoryEntryId] = useState<string | null>(null);
    const [showGenerateAllChaptersConfirm, setShowGenerateAllChaptersConfirm] = useState(false);

    // 現在の章と草案を取得
    const currentChapter = useMemo(() => {
        if (!selectedChapterId || !currentProject) return null;
        return currentProject.chapters.find(c => c.id === selectedChapterId) || null;
    }, [selectedChapterId, currentProject]);

    const draft = useMemo(() => {
        if (!selectedChapterId || !currentProject) return '';
        // まずローカルステート（chapterDrafts）を確認（最新の編集内容を優先）
        if (chapterDrafts[selectedChapterId] !== undefined) {
            return chapterDrafts[selectedChapterId];
        }
        // ローカルステートにない場合は、プロジェクトから取得
        const chapter = currentProject.chapters.find(c => c.id === selectedChapterId);
        return chapter?.draft || '';
    }, [selectedChapterId, currentProject, chapterDrafts]);

    const getChapterDetails = useCallback((chapter: { characters?: string[]; setting?: string; mood?: string; keyEvents?: string[]; knowledge?: string; foreshadowing?: string }) => {
        if (!currentProject) return { characters: '未設定', setting: '未設定', mood: '未設定', keyEvents: '未設定', planNotes: '' };
        return getChapterDetailsFn(chapter, currentProject.characters);
    }, [currentProject]);

    // プロジェクトコンテキスト情報を取得（contextSettingsでフィルタリング）
    const getProjectContextInfo = useCallback(() => {
        if (!currentProject) return { worldSettings: '', glossary: '', relationships: '', plotInfo: '', timeline: '' };

        // 整形は先回り生成と共通（services/context/formatProjectContext.ts）。
        // トグルOFFは空文字、ONで中身が無ければ「特になし」という従来の区別は維持する
        const withToggle = (enabled: boolean, text: string): string =>
            enabled ? (text || '特になし') : '';

        const worldSettingsText = withToggle(contextSettings.worldSettings, formatWorldSettings(currentProject));
        const glossaryText = withToggle(contextSettings.glossary, formatGlossary(currentProject));
        const relationshipsText = withToggle(contextSettings.relationships, formatRelationships(currentProject));
        const timelineText = withToggle(contextSettings.timeline, formatTimeline(currentProject));

        // プロット情報（常に含める）
        const plot = currentProject.plot;
        let plotInfo = '構成情報なし';

        if (plot.structure === 'kishotenketsu') {
            plotInfo = `全体構造: 起承転結
起: ${plot.ki?.substring(0, 50) || '未設定'}...
承: ${plot.sho?.substring(0, 50) || '未設定'}...
転: ${plot.ten?.substring(0, 50) || '未設定'}...
結: ${plot.ketsu?.substring(0, 50) || '未設定'}...`;
        } else if (plot.structure === 'three-act') {
            plotInfo = `全体構造: 三幕構成
第1幕: ${plot.act1?.substring(0, 50) || '未設定'}...
第2幕: ${plot.act2?.substring(0, 50) || '未設定'}...
第3幕: ${plot.act3?.substring(0, 50) || '未設定'}...`;
        } else if (plot.structure === 'four-act') {
            plotInfo = `全体構造: 四幕構成
第1幕: ${plot.fourAct1?.substring(0, 50) || '未設定'}...
第2幕: ${plot.fourAct2?.substring(0, 50) || '未設定'}...
第3幕: ${plot.fourAct3?.substring(0, 50) || '未設定'}...
第4幕: ${plot.fourAct4?.substring(0, 50) || '未設定'}...`;
        } else if (plot.structure === 'heroes-journey') {
            plotInfo = `全体構造: ヒーローズ・ジャーニー
日常の世界: ${plot.hj1?.substring(0, 50) || '未設定'}...
冒険への誘い: ${plot.hj2?.substring(0, 50) || '未設定'}...
境界越え: ${plot.hj3?.substring(0, 50) || '未設定'}...
試練と仲間: ${plot.hj4?.substring(0, 50) || '未設定'}...
最大の試練: ${plot.hj5?.substring(0, 50) || '未設定'}...
報酬: ${plot.hj6?.substring(0, 50) || '未設定'}...
帰路: ${plot.hj7?.substring(0, 50) || '未設定'}...
復活と帰還: ${plot.hj8?.substring(0, 50) || '未設定'}...`;
        } else if (plot.structure === 'beat-sheet') {
            plotInfo = `全体構造: ビートシート
導入: ${plot.bs1?.substring(0, 50) || '未設定'}...
決断: ${plot.bs2?.substring(0, 50) || '未設定'}...
試練: ${plot.bs3?.substring(0, 50) || '未設定'}...
転換点: ${plot.bs4?.substring(0, 50) || '未設定'}...
危機: ${plot.bs5?.substring(0, 50) || '未設定'}...
クライマックス: ${plot.bs6?.substring(0, 50) || '未設定'}...
結末: ${plot.bs7?.substring(0, 50) || '未設定'}...`;
        } else if (plot.structure === 'mystery-suspense') {
            plotInfo = `全体構造: ミステリー・サスペンス
発端: ${plot.ms1?.substring(0, 50) || '未設定'}...
捜査（初期）: ${plot.ms2?.substring(0, 50) || '未設定'}...
仮説とミスリード: ${plot.ms3?.substring(0, 50) || '未設定'}...
第二の事件/急展開: ${plot.ms4?.substring(0, 50) || '未設定'}...
手がかりの統合: ${plot.ms5?.substring(0, 50) || '未設定'}...
解決: ${plot.ms6?.substring(0, 50) || '未設定'}...
エピローグ: ${plot.ms7?.substring(0, 50) || '未設定'}...`;
        }

        return {
            worldSettings: worldSettingsText,
            glossary: glossaryText,
            relationships: relationshipsText,
            plotInfo,
            timeline: timelineText,
        };
    }, [currentProject, contextSettings]);

    /**
     * コンテキスト文字数計算（モーダル表示用）。
     *
     * トグルの状態に関係なく全セクションの文字数を返す。「この設定を含めると
     * 何文字増えるか」を見てトグルを決める画面なので、OFFのセクションを0にすると
     * 判断材料が消える（＝getProjectContextInfo からは導出できない）。
     * 整形自体は共有しているため、表示される増分と実際の増分がずれることはない。
     */
    const getContextCharCounts = useCallback(() => {
        if (!currentProject) return { glossary: 0, relationships: 0, worldSettings: 0, timeline: 0 };
        return {
            glossary: formatGlossary(currentProject).length,
            relationships: formatRelationships(currentProject).length,
            worldSettings: formatWorldSettings(currentProject).length,
            timeline: formatTimeline(currentProject).length,
        };
    }, [currentProject]);

    // カスタムプロンプトの構築
    const buildCustomPrompt = useCallback((args: {
        currentChapter: { title: string; summary: string };
        chapterDetails: ChapterDetails;
        projectCharacters: string;
        previousStory: string;
        previousChapterEnd?: string;
        contextInfo?: { worldSettings: string; glossary: string; relationships: string; plotInfo: string; timeline: string };
    }) => {
        const { currentChapter, chapterDetails, projectCharacters, previousStory, previousChapterEnd = '', contextInfo = { worldSettings: '', glossary: '', relationships: '', plotInfo: '', timeline: '' } } = args;

        const writingStyle = currentProject?.writingStyle || {};
        const style = writingStyle.style || '現代小説風';
        const perspective = writingStyle.perspective || '';
        const formality = writingStyle.formality || '';
        const rhythm = writingStyle.rhythm || '';
        const metaphor = writingStyle.metaphor || '';
        const dialogue = writingStyle.dialogue || '';
        const emotion = writingStyle.emotion || '';
        const tone = writingStyle.tone || '';

        const styleDetailsArray: string[] = [];
        if (perspective || formality || rhythm || metaphor || dialogue || emotion || tone) {
            styleDetailsArray.push('【文体の詳細指示】');
            if (perspective) styleDetailsArray.push(`- **人称**: ${perspective}`);
            if (formality) styleDetailsArray.push(`- **硬軟**: ${formality}`);
            if (rhythm) styleDetailsArray.push(`- **リズム**: ${rhythm}`);
            if (metaphor) styleDetailsArray.push(`- **比喩表現**: ${metaphor}`);
            if (dialogue) styleDetailsArray.push(`- **会話比率**: ${dialogue}`);
            if (emotion) styleDetailsArray.push(`- **感情描写**: ${emotion}`);
            if (tone) styleDetailsArray.push(`\n【参考となるトーン】\n${tone}`);
        }
        // 文体見本（few-shot）。選択肢ラベルより直接的に文体を伝える
        if (currentProject?.styleSample) {
            styleDetailsArray.push(`\n【文体見本（最重要・この文章の雰囲気・文体・語り口に合わせて執筆する）】\n---\n${currentProject.styleSample}\n---\n※見本の内容（出来事・人物）を流用せず、文体・リズム・語彙の傾向だけを真似てください。`);
        }
        const styleDetails = styleDetailsArray.length > 0 ? styleDetailsArray.join('\n') + '\n' : '';

        let plotStructure = '';
        if (currentProject?.plot?.structure === 'kishotenketsu') {
            plotStructure = `起承転結構成\n起: ${currentProject.plot.ki || '未設定'}\n承: ${currentProject.plot.sho || '未設定'}\n転: ${currentProject.plot.ten || '未設定'}\n結: ${currentProject.plot.ketsu || '未設定'}`;
        } else if (currentProject?.plot?.structure === 'three-act') {
            plotStructure = `三幕構成\n第1幕: ${currentProject.plot.act1 || '未設定'}\n第2幕: ${currentProject.plot.act2 || '未設定'}\n第3幕: ${currentProject.plot.act3 || '未設定'}`;
        } else if (currentProject?.plot?.structure === 'four-act') {
            plotStructure = `四幕構成\n第1幕: ${currentProject.plot.fourAct1 || '未設定'}\n第2幕: ${currentProject.plot.fourAct2 || '未設定'}\n第3幕: ${currentProject.plot.fourAct3 || '未設定'}\n第4幕: ${currentProject.plot.fourAct4 || '未設定'}`;
        } else if (currentProject?.plot?.structure === 'heroes-journey') {
            plotStructure = `ヒーローズ・ジャーニー\n日常の世界: ${currentProject.plot.hj1 || '未設定'}\n冒険への誘い: ${currentProject.plot.hj2 || '未設定'}\n境界越え: ${currentProject.plot.hj3 || '未設定'}\n試練と仲間: ${currentProject.plot.hj4 || '未設定'}\n最大の試練: ${currentProject.plot.hj5 || '未設定'}\n報酬: ${currentProject.plot.hj6 || '未設定'}\n帰路: ${currentProject.plot.hj7 || '未設定'}\n復活と帰還: ${currentProject.plot.hj8 || '未設定'}`;
        } else if (currentProject?.plot?.structure === 'beat-sheet') {
            plotStructure = `ビートシート\n導入 (Setup): ${currentProject.plot.bs1 || '未設定'}\n決断 (Break into Two): ${currentProject.plot.bs2 || '未設定'}\n試練 (Fun and Games): ${currentProject.plot.bs3 || '未設定'}\n転換点 (Midpoint): ${currentProject.plot.bs4 || '未設定'}\n危機 (All Is Lost): ${currentProject.plot.bs5 || '未設定'}\nクライマックス (Finale): ${currentProject.plot.bs6 || '未設定'}\n結末 (Final Image): ${currentProject.plot.bs7 || '未設定'}`;
        } else if (currentProject?.plot?.structure === 'mystery-suspense') {
            plotStructure = `ミステリー・サスペンス構成\n発端（事件発生）: ${currentProject.plot.ms1 || '未設定'}\n捜査（初期）: ${currentProject.plot.ms2 || '未設定'}\n仮説とミスリード: ${currentProject.plot.ms3 || '未設定'}\n第二の事件/急展開: ${currentProject.plot.ms4 || '未設定'}\n手がかりの統合: ${currentProject.plot.ms5 || '未設定'}\n解決（真相解明）: ${currentProject.plot.ms6 || '未設定'}\nエピローグ: ${currentProject.plot.ms7 || '未設定'}`;
        } else {
            plotStructure = contextInfo.plotInfo || '未設定';
        }

        // 設定類は全量が連結されるため、プロンプト全体のCAPに当たる前にここで予算内へ収める。
        // 逐語で入るもの（前章末尾・文体見本・前章あらすじ）は先に差し引く
        const contextBudget =
            getInputCharBudget(settings) -
            previousStory.length -
            previousChapterEnd.length -
            (currentProject?.styleSample?.length ?? 0);
        const clampedContext = clampContextSections(
            projectCharacters,
            [
                { heading: '【キャラクター相関図】', body: contextInfo.relationships },
                { heading: '【重要用語集】', body: contextInfo.glossary },
                { heading: '【設定資料・世界観】', body: contextInfo.worldSettings },
                { heading: '【タイムライン】', body: contextInfo.timeline },
            ],
            contextBudget
        );

        const basePrompt = aiService.buildPrompt('draft', 'generateSingle', {
            chapterTitle: currentChapter.title,
            chapterSummary: currentChapter.summary,
            characters: chapterDetails.characters,
            setting: chapterDetails.setting,
            mood: chapterDetails.mood,
            keyEvents: chapterDetails.keyEvents,
            chapterPlanNotes: chapterDetails.planNotes,
            projectTitle: currentProject?.title || '未設定',
            mainGenre: currentProject?.mainGenre || '未設定',
            subGenre: currentProject?.subGenre || '未設定',
            targetReader: currentProject?.targetReader || '未設定',
            previousStory: previousStory || 'これが最初の章です。',
            previousChapterEnd: previousChapterEnd ? `\n【直前の章のラストシーン（接続用）】\n以下の文章は、直前の章の終わりの部分です。この流れを汲んで、自然に接続するように新しい章を書き始めてください。\n---\n${previousChapterEnd}\n---` : '',
            projectCharacters: clampedContext,
            plotTheme: currentProject?.plot?.theme || '未設定',
            plotSetting: currentProject?.plot?.setting || '未設定',
            plotStructure: plotStructure,
            style: style,
            styleDetails: styleDetails,
            customPrompt: useCustomPrompt && customPrompt.trim() ? `\n\n【カスタム執筆指示】\n${customPrompt}` : '',
        });

        if (useCustomPrompt && customPrompt.trim()) {
            // カスタムプロンプトをサニタイズして追加
            const sanitizedCustomPrompt = sanitizeInputForPrompt(customPrompt);
            return `${basePrompt}${basePrompt.includes('【カスタム執筆指示】') ? '' : '\n\n【カスタム執筆指示】\n'}${sanitizedCustomPrompt}`;
        }

        return basePrompt;
    }, [currentProject, useCustomPrompt, customPrompt, settings]);

    // 章草案の保存
    const handleSaveChapterDraft = useCallback(async (chapterId: string, content: string) => {
        if (!currentProject) return;

        await updateProject(latest => updateDraft(latest, chapterId, content), true, currentProject.id);
    }, [currentProject, updateProject]);

    // 草案の更新
    const handleDraftUpdate = useCallback((content: string) => {
        if (!selectedChapterId || !currentProject) return;
        void updateProject(latest => updateDraft(latest, selectedChapterId, content), false, currentProject.id)
            .catch(error => console.error('草案の更新に失敗しました', error));
    }, [selectedChapterId, currentProject, updateProject]);

    // 章変更ハンドラー（現在の章の草案を保存してから新しい章に切り替え）
    const handleChapterChange = useCallback(async (newChapterId: string | null) => {
        // 現在の章の草案を保存
        if (selectedChapterId && currentProject) {
            try { await updateProject(() => ({}), true, currentProject.id); }
            catch (error) { showError(error instanceof Error ? error.message : '保存に失敗しました'); return; }
        }
        // 新しい章を設定
        setSelectedChapterId(newChapterId);

        // sessionStorageに保存してDraftStepと同期
        if (currentProject) {
            if (newChapterId) {
                sessionStorage.setItem(`draftSelectedChapter_${currentProject.id}`, newChapterId);
                // CustomEventを発火してDraftStepに通知
                window.dispatchEvent(new CustomEvent('draftChapterSelected', { detail: { chapterId: newChapterId, projectId: currentProject.id, source: 'draftAssistantPanel' } }));
            } else {
                sessionStorage.removeItem(`draftSelectedChapter_${currentProject.id}`);
            }
        }
    }, [selectedChapterId, currentProject, updateProject, showError]);

    // AIログ管理
    const { aiLogs, addLog } = useAILog({
        projectId: currentProject?.id,
        chapterId: selectedChapterId || undefined,
        autoLoad: true,
    });

    // AI生成フック
    const {
        isGenerating,
        currentGenerationAction,
        handleAIGenerate,
        handleContinueGeneration,
        handleDescriptionEnhancement,
        handleStyleAdjustment,
        handleShortenText,
        handleChapterImprovement,
        analyzeWeaknesses,
        applyWeaknessFixes,
        handleFixCharacterInconsistencies,
        handleCancelGeneration,
    } = useAIGeneration({
        currentProject,
        currentChapter,
        draft,
        selectedChapter: selectedChapterId,
        settings,
        isConfigured,
        onDraftUpdate: handleDraftUpdate,
        onSaveChapterDraft: handleSaveChapterDraft,
        onError: showError,
        onWarning: showWarning,
        onCompletionToast: (message) => {
            showSuccess(message);
        },
        addLog,
        getChapterDetails,
        getProjectContextInfo,
        buildCustomPrompt,
        setImprovementLogs,
        reviewDraftResult: true,
        narrativeInstructions: useCustomPrompt ? customPrompt : '',
    });

    // 弱点特定ハンドラ
    const handleAnalyzeWeaknesses = useCallback(async () => {
        const result = await analyzeWeaknesses();
        if (result) {
            setCritiqueWeaknesses(result.weaknesses);
            setCritiqueSummary(result.critiqueSummary);
            setRawCritique(result.rawCritique);
            setShowCritiqueModal(true);
        }
    }, [analyzeWeaknesses]);

    // 弱点修正ハンドラ
    const handleApplyFixes = useCallback(async (selectedWeaknesses: WeaknessItem[]) => {
        await applyWeaknessFixes(selectedWeaknesses, rawCritique);
        setShowCritiqueModal(false);
    }, [applyWeaknessFixes, rawCritique]);

    // 全章一括生成用のAIログ管理（章未選択時用）
    const { aiLogs: allChaptersLogs, addLog: addAllChaptersLog, loadLogs: loadAllChaptersLogs } = useAILog({
        projectId: currentProject?.id,
        chapterId: undefined, // 全章生成ログは章IDなしで管理
        autoLoad: false,
    });

    // 全章一括生成フック
    const {
        isGeneratingAllChapters,
        generationProgress,
        generationStatus,
        chapterProgressList,
        handleGenerateAllChapters,
        handleCancelAllChaptersGeneration,
    } = useAllChaptersGeneration({
        currentProject,
        settings,
        isConfigured,
        getChapterDetails,
        onError: (message: string, duration?: number, options?: { title?: string; details?: string }) => {
            showError(message, duration, options);
            try {
                handleAIError(categorizeError(new Error(options?.title ? `${options.title}: ${message}` : message)));
            } catch {
                // フォールバック確認に失敗しても処理を継続
            }
        },
        onWarning: showWarning,
        updateProject,
        setChapterDrafts,
        setShowCompletionToast: (message: string | null) => {
            if (message) {
                // 全章生成は長時間処理。別ステップに移動していても気づけるよう、
                // グローバルかつ消えない（残る）完了トーストで通知する。
                showSuccess(message, undefined, {
                    title: '全章生成が完了しました',
                    persistent: true,
                });
            }
        },
        addLog: addAllChaptersLog,
    });

    // テキスト選択機能は削除

    // 全章生成ログの読み込み（初回と全章生成完了時）
    useEffect(() => {
        if (currentProject && !selectedChapterId) {
            loadAllChaptersLogs();
        }
    }, [currentProject, selectedChapterId, loadAllChaptersLogs]);

    // 全章生成完了時にログを再読み込み
    useEffect(() => {
        if (!isGeneratingAllChapters && currentProject && !selectedChapterId) {
            // 少し遅延させてログが保存されるのを待つ
            const timeout = setTimeout(() => {
                loadAllChaptersLogs();
            }, 1000);
            return () => clearTimeout(timeout);
        }
    }, [isGeneratingAllChapters, currentProject, selectedChapterId, loadAllChaptersLogs]);

    // コンテキスト設定の保存・読み込み
    // refでプロジェクトIDを追跡し、プロジェクト切替時のrace conditionを防ぐ
    const contextSettingsProjectIdRef = useRef<string | null>(null);
    const prevContextProjectIdRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        if (!currentProject) return;
        // プロジェクトIDが変わった場合のみ読み込み処理を実行
        if (prevContextProjectIdRef.current === currentProject.id) return;
        prevContextProjectIdRef.current = currentProject.id;
        contextSettingsProjectIdRef.current = currentProject.id;

        const saved = localStorage.getItem(`contextSettings_${currentProject.id}`);
        if (saved) {
            try {
                setContextSettings({ ...DEFAULT_CONTEXT_SETTINGS, ...JSON.parse(saved) });
            } catch {
                setContextSettings(DEFAULT_CONTEXT_SETTINGS);
            }
        } else {
            // 保存データなし → デフォルト値にリセット（プロジェクト切替時の設定引き継ぎを防ぐ）
            setContextSettings(DEFAULT_CONTEXT_SETTINGS);
        }
    }, [currentProject]);

    useEffect(() => {
        // contextSettingsの変化時のみ保存（currentProjectの変化時は発火しない）
        if (contextSettingsProjectIdRef.current) {
            localStorage.setItem(`contextSettings_${contextSettingsProjectIdRef.current}`, JSON.stringify(contextSettings));
        }
    }, [contextSettings]);

    // カスタムプロンプトの保存・読み込み
    useEffect(() => {
        if (currentProject) {
            const savedCustomPrompt = localStorage.getItem(`customPrompt_${currentProject.id}`);
            const savedUseCustomPrompt = localStorage.getItem(`useCustomPrompt_${currentProject.id}`);

            if (savedCustomPrompt) {
                setCustomPrompt(savedCustomPrompt);
            }
            if (savedUseCustomPrompt === 'true') {
                setUseCustomPrompt(true);
            }
        }
    }, [currentProject]);

    useEffect(() => {
        if (currentProject) {
            localStorage.setItem(`customPrompt_${currentProject.id}`, customPrompt);
            localStorage.setItem(`useCustomPrompt_${currentProject.id}`, useCustomPrompt.toString());
        }
    }, [customPrompt, useCustomPrompt, currentProject]);

    // DraftStepからの章選択変更を監視して同期
    useEffect(() => {
        if (!currentProject) return;

        const handleChapterSelected = (e: Event) => {
            const customEvent = e as CustomEvent<{ chapterId: string; projectId: string; source?: string }>;
            // 自分が発火したイベントは無視
            if (customEvent.detail.source === 'draftAssistantPanel') return;
            // 執筆の駅からの頼みごとで章を固定している間は、別の章へ引き戻されないようにする
            const locked = chapterLockRef.current;
            if (locked && customEvent.detail.chapterId !== locked) return;

            if (customEvent.detail.projectId === currentProject.id && customEvent.detail.chapterId !== selectedChapterId) {
                setSelectedChapterId(customEvent.detail.chapterId);
            }
        };

        window.addEventListener('draftChapterSelected', handleChapterSelected);

        return () => {
            window.removeEventListener('draftChapterSelected', handleChapterSelected);
        };
    }, [currentProject, selectedChapterId]);

    // 履歴スナップショット作成
    const createHistorySnapshot = useCallback(
        async (type: HistoryEntryType, options?: { content?: string; label?: string; force?: boolean }) => {
            if (!currentProject || !selectedChapterId) return false;
            const content = options?.content ?? draft;
            const normalizedContent = content ?? '';

            let entryWasAdded = false;
            const label = options?.label || HISTORY_TYPE_LABELS[type] || '履歴';

            const previousEntries = chapterHistories[selectedChapterId] || [];
            if (!options?.force && previousEntries[0]?.content === normalizedContent) {
                return false;
            }

            try {
                const entryId = await databaseService.saveHistoryEntry(
                    currentProject.id,
                    selectedChapterId,
                    {
                        content: normalizedContent,
                        type,
                        label,
                    }
                );

                entryWasAdded = true;
                lastSnapshotContentRef.current = normalizedContent;

                const newEntry: ChapterHistoryEntry = {
                    id: entryId,
                    timestamp: Date.now(),
                    content: normalizedContent,
                    type,
                    label,
                };

                setChapterHistories(prev => {
                    const updatedEntries = [newEntry, ...previousEntries].slice(0, HISTORY_MAX_ENTRIES);
                    return {
                        ...prev,
                        [selectedChapterId]: updatedEntries,
                    };
                });

                if (entryWasAdded) {
                    setSelectedHistoryEntryId(entryId);
                }
            } catch (error) {
                console.error('章履歴の保存に失敗しました:', error);
                return false;
            }

            return entryWasAdded;
        },
        [currentProject, selectedChapterId, draft, chapterHistories]
    );

    // 履歴の自動保存
    const historyAutoSaveTimeoutRef = useRef<number | null>(null);
    useEffect(() => {
        if (!currentProject || !selectedChapterId) return;

        if (historyAutoSaveTimeoutRef.current) {
            clearTimeout(historyAutoSaveTimeoutRef.current);
            historyAutoSaveTimeoutRef.current = null;
        }

        if (draft === lastSnapshotContentRef.current) return;

        historyAutoSaveTimeoutRef.current = window.setTimeout(() => {
            createHistorySnapshot('auto').catch(error => {
                console.error('自動履歴保存エラー:', error);
            });
            historyAutoSaveTimeoutRef.current = null;
        }, HISTORY_AUTO_SAVE_DELAY);

        return () => {
            if (historyAutoSaveTimeoutRef.current) {
                clearTimeout(historyAutoSaveTimeoutRef.current);
                historyAutoSaveTimeoutRef.current = null;
            }
        };
    }, [draft, currentProject, selectedChapterId, createHistorySnapshot]);

    // 履歴の読み込み
    useEffect(() => {
        if (!currentProject || !selectedChapterId) return;
        if (historyLoadedChaptersRef.current.has(selectedChapterId)) return;

        const loadHistory = async () => {
            try {
                const entries = await databaseService.getHistoryEntries(
                    currentProject.id,
                    selectedChapterId
                );

                setChapterHistories(prev => ({
                    ...prev,
                    [selectedChapterId]: entries,
                }));

                if (entries[0]) {
                    lastSnapshotContentRef.current = entries[0].content;
                    setSelectedHistoryEntryId(entries[0].id);
                } else {
                    const fallbackContent =
                        currentProject.chapters.find(chapter => chapter.id === selectedChapterId)?.draft || '';
                    lastSnapshotContentRef.current = fallbackContent;
                }

                historyLoadedChaptersRef.current.add(selectedChapterId);
            } catch (error) {
                console.error('章履歴の読み込みに失敗しました:', error);
                setChapterHistories(prev => ({
                    ...prev,
                    [selectedChapterId]: [],
                }));
                historyLoadedChaptersRef.current.add(selectedChapterId);
            }
        };

        loadHistory();
    }, [currentProject, selectedChapterId]);

    // 履歴エントリの選択状態を管理
    useEffect(() => {
        if (!selectedChapterId) {
            if (selectedHistoryEntryId !== null) {
                setSelectedHistoryEntryId(null);
            }
            return;
        }

        const entries = chapterHistories[selectedChapterId] || [];
        if (!entries.length) {
            if (selectedHistoryEntryId !== null) {
                setSelectedHistoryEntryId(null);
            }
            return;
        }

        const exists = entries.some(entry => entry.id === selectedHistoryEntryId);
        if (!exists) {
            setSelectedHistoryEntryId(entries[0].id);
        }
    }, [chapterHistories, selectedChapterId, selectedHistoryEntryId]);

    // 履歴の復元
    const handleRestoreHistoryEntry = useCallback(async () => {
        if (!selectedChapterId || !selectedHistoryEntryId) return;

        const entries = chapterHistories[selectedChapterId] || [];
        const selectedEntry = entries.find(e => e.id === selectedHistoryEntryId);
        if (!selectedEntry) return;

        if (selectedEntry.content === draft) return;

        await createHistorySnapshot('restore', {
            content: draft,
            label: '復元前スナップショット',
            force: true,
        });

        const nextContent = selectedEntry.content;
        handleDraftUpdate(nextContent);
        await handleSaveChapterDraft(selectedChapterId, nextContent);

        showSuccess('履歴を復元しました');
    }, [selectedChapterId, selectedHistoryEntryId, chapterHistories, draft, createHistorySnapshot, handleDraftUpdate, handleSaveChapterDraft, showSuccess]);

    // 履歴の削除
    const handleDeleteHistoryEntry = useCallback(async (entryId: string) => {
        if (!currentProject || !selectedChapterId) return;

        try {
            await databaseService.deleteHistoryEntry(entryId);

            setChapterHistories(prev => {
                const entries = prev[selectedChapterId] || [];
                const updatedEntries = entries.filter(e => e.id !== entryId);

                if (selectedHistoryEntryId === entryId) {
                    setSelectedHistoryEntryId(null);
                }

                return {
                    ...prev,
                    [selectedChapterId]: updatedEntries,
                };
            });

            showSuccess('履歴を削除しました');
        } catch (error) {
            console.error('履歴の削除エラー:', error);
            handleError(
                error,
                '履歴の削除',
                {
                    title: '履歴の削除に失敗しました',
                    duration: 5000,
                }
            );
        }
    }, [currentProject, selectedChapterId, selectedHistoryEntryId, showSuccess, handleError]);

    // 履歴差分の計算
    const historyEntries = useMemo(
        () => (selectedChapterId ? chapterHistories[selectedChapterId] || [] : []),
        [chapterHistories, selectedChapterId]
    );

    const selectedHistoryEntry = useMemo(() => {
        if (!selectedChapterId || !selectedHistoryEntryId) return null;
        const entries = chapterHistories[selectedChapterId] || [];
        return entries.find(entry => entry.id === selectedHistoryEntryId) || null;
    }, [chapterHistories, selectedChapterId, selectedHistoryEntryId]);

    const historyDiffSegments = useMemo<Change[]>(() => {
        if (!selectedHistoryEntry) return [];
        return diffLines(selectedHistoryEntry.content ?? '', draft ?? '');
    }, [selectedHistoryEntry, draft]);

    const hasHistoryDiff = useMemo(
        () => historyDiffSegments.some(segment => segment.added || segment.removed),
        [historyDiffSegments]
    );

    // 手動スナップショット
    const handleManualHistorySnapshot = useCallback(async () => {
        await createHistorySnapshot('manual', { force: true, label: '手動保存' });
        showSuccess('履歴を保存しました');
    }, [createHistorySnapshot, showSuccess]);

    // 履歴詳細表示
    const handleViewHistoryDetail = useCallback((entry: ChapterHistoryEntry) => {
        const index = historyEntries.findIndex(e => e.id === entry.id);
        setViewingHistoryIndex(index >= 0 ? index : null);
        setViewingHistoryEntry(entry);
    }, [historyEntries]);

    const handleCloseHistoryModal = useCallback(() => {
        setViewingHistoryEntry(null);
        setViewingHistoryIndex(null);
    }, []);

    const handleNavigateHistory = useCallback((index: number) => {
        if (index >= 0 && index < historyEntries.length) {
            setViewingHistoryIndex(index);
            setViewingHistoryEntry(historyEntries[index]);
        }
    }, [historyEntries]);

    // モーダル表示中の履歴エントリの差分を計算
    const viewingHistoryDiffSegments = useMemo<Change[]>(() => {
        if (!viewingHistoryEntry || !draft) return [];
        return diffLines(viewingHistoryEntry.content ?? '', draft ?? '');
    }, [viewingHistoryEntry, draft]);

    // 折りたたみセクションのトグル
    const toggleSection = useCallback((sectionId: string) => {
        setExpandedSections(prev => {
            const next = new Set(prev);
            if (next.has(sectionId)) {
                next.delete(sectionId);
            } else {
                next.add(sectionId);
            }
            return next;
        });
    }, []);

    // ---- 新UIの執筆の駅からの頼みごと（見出し行の下書き・選んだ文の書き直し・一括下書き） ----
    const { getCurrentProject } = useProjectForBulk();
    const { pendingResults } = usePendingResult();
    const stageRewrite = useDraftResult(currentProject, selectedChapterId, draft);
    const latestRef = useRef({
        handleAIGenerate, handleContinueGeneration, handleChapterChange, stageRewrite,
        selectedChapterId, currentChapter, draft, currentProject, settings, isConfigured, pendingCount: pendingResults.length,
    });
    latestRef.current = {
        handleAIGenerate, handleContinueGeneration, handleChapterChange, stageRewrite,
        selectedChapterId, currentChapter, draft, currentProject, settings, isConfigured, pendingCount: pendingResults.length,
    };
    // 章を切り替えてから、その章の内容で描き直されるのを待つ
    const chapterWaitersRef = useRef<{ id: string; resolve: () => void }[]>([]);
    useEffect(() => {
        if (!currentChapter) return;
        chapterWaitersRef.current = chapterWaitersRef.current.filter(w => {
            if (w.id !== currentChapter.id) return true;
            w.resolve();
            return false;
        });
    }, [currentChapter]);
    const waitForChapter = useCallback(async (chapterId: string) => {
        chapterLockRef.current = chapterId;
        if (latestRef.current.currentChapter?.id !== chapterId) {
            const ready = new Promise<void>((resolve, reject) => {
                chapterWaitersRef.current.push({ id: chapterId, resolve });
                window.setTimeout(() => reject(new Error('章を切り替えられませんでした')), 8000);
            });
            await latestRef.current.handleChapterChange(chapterId);
            await ready;
        }
        // 切り替えの途中で別の章に戻された場合は、違う章に書き込まないよう止める
        if (latestRef.current.currentChapter?.id !== chapterId || latestRef.current.selectedChapterId !== chapterId) {
            throw new Error('章を切り替えられなかったため止めました');
        }
    }, []);
    // 頼みごとを章を固定したまま実行し、終わったら固定を外す
    const withChapterLock = useCallback(async <T,>(run: () => Promise<T>): Promise<T> => {
        try { return await run(); } finally { chapterLockRef.current = null; }
    }, []);
    const bulkStopRef = useRef(false);

    useEffect(() => {
        const withoutAutoOpen = async (run: () => Promise<void>) => {
            setDraftReviewAutoOpen(false);
            try { await run(); } finally { setDraftReviewAutoOpen(true); }
        };

        const runBulk = async (ids: string[]) => {
            if (getBulkProgress().running || ids.length === 0) return;
            if (!latestRef.current.isConfigured) {
                showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。');
                return;
            }
            bulkStopRef.current = false;
            setBulkProgress({ ids, done: [], current: null, running: true, stopping: false });
            await withChapterLock(async () => { try {
                for (const id of ids) {
                    if (bulkStopRef.current) break;
                    setBulkProgress(prev => ({ ...prev, current: id }));
                    await waitForChapter(id);
                    const before = getCurrentProject()?.chapters.find(c => c.id === id)?.draft ?? '';
                    const pendingBefore = latestRef.current.pendingCount;
                    if (bulkStopRef.current) break;
                    await withoutAutoOpen(() => latestRef.current.handleAIGenerate());
                    // 生成側は失敗をトーストで知らせて戻るので、本文か受け取り箱が増えたかで成否を見る
                    // 受け取り箱の数は描き直しのあとで増えるので、少しだけ待って確かめる
                    const produced = () => (getCurrentProject()?.chapters.find(c => c.id === id)?.draft ?? '') !== before || latestRef.current.pendingCount > pendingBefore;
                    for (let t = 0; t < 20 && !produced(); t++) await new Promise(r => window.setTimeout(r, 50));
                    if (!produced()) {
                        const title = getCurrentProject()?.chapters.find(c => c.id === id)?.title ?? '';
                        setBulkProgress(prev => ({ ...prev, current: null, error: `「${title}」の下書きを作れなかったため止めました` }));
                        break;
                    }
                    setBulkProgress(prev => ({ ...prev, done: [...prev.done, id], current: null }));
                }
            } catch (error) {
                setBulkProgress(prev => ({ ...prev, current: null, error: error instanceof Error ? error.message : '一括下書きを続けられませんでした' }));
            } finally {
                setBulkProgress(prev => ({ ...prev, running: false, stopping: false, current: null }));
            } });
        };

        const runRewrite = async (cmd: Extract<DraftCommand, { action: 'rewrite' }>) => {
            const L0 = latestRef.current;
            if (!L0.isConfigured) { showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。'); return; }
            try { await waitForChapter(cmd.chapterId); }
            catch (error) { chapterLockRef.current = null; showError(error instanceof Error ? error.message : '章を切り替えられませんでした'); return; }
            chapterLockRef.current = null;
            const L = latestRef.current;
            const base = L.draft;
            if (!L.currentProject || !L.currentChapter || base.slice(cmd.start, cmd.end) !== cmd.text) {
                showWarning('選んだ文が本文の中に見つかりません。本文が変わった可能性があるので、もう一度選んでください。');
                return;
            }
            const prompt = buildRewritePrompt({
                projectTitle: L.currentProject.title,
                chapterTitle: L.currentChapter.title,
                before: base.slice(Math.max(0, cmd.start - 800), cmd.start),
                target: cmd.text,
                after: base.slice(cmd.end, cmd.end + 400),
                direction: cmd.direction,
                style: L.currentProject.writingStyle?.style,
            });
            try {
                const response = await aiService.generateContent({
                    prompt,
                    type: 'draft',
                    settings: L.settings,
                    projectId: L.currentProject.id,
                    chapterId: cmd.chapterId,
                    purpose: 'prose',
                });
                const rewritten = response.content?.trim();
                if (response.error || !rewritten) throw new Error(response.error || 'AIから書き直し案を受け取れませんでした');
                const newText = base.slice(0, cmd.start) + rewritten + base.slice(cmd.end);
                await withoutAutoOpen(async () => {
                    await L.stageRewrite(newText, '書き直し案を本文に入れました', {
                        review: true,
                        notice: `選んだ${cmd.text.length}字を書き直した案です。ほかの部分は変わりません。`,
                    });
                });
            } catch (error) {
                showError(error instanceof Error ? error.message : '書き直しに失敗しました', 7000, { title: '書き直しエラー' });
            }
        };

        const handler = (e: Event) => {
            const cmd = (e as CustomEvent<DraftCommand>).detail;
            switch (cmd.action) {
                case 'generate':
                case 'continue':
                    void (async () => {
                        try {
                            await withChapterLock(async () => {
                                await waitForChapter(cmd.chapterId);
                                const L = latestRef.current;
                                await withoutAutoOpen(() => (cmd.action === 'generate' ? L.handleAIGenerate() : L.handleContinueGeneration()));
                            });
                        } catch (error) {
                            showError(error instanceof Error ? error.message : 'AI生成を始められませんでした');
                        }
                    })();
                    break;
                case 'rewrite':
                    void runRewrite(cmd);
                    break;
                case 'bulk':
                    void runBulk(cmd.chapterIds);
                    break;
                case 'bulkStop':
                    bulkStopRef.current = true;
                    setBulkProgress(prev => (prev.running ? { ...prev, stopping: true } : prev));
                    break;
            }
        };
        window.addEventListener(DRAFT_COMMAND_EVENT, handler);
        return () => window.removeEventListener(DRAFT_COMMAND_EVENT, handler);
    }, [waitForChapter, withChapterLock, getCurrentProject, showError, showWarning]);

    if (!currentProject) return null;

    const hasDraft = Boolean(draft.trim());
    const isFullDraftGenerating = isGenerating && currentGenerationAction === 'fullDraft';
    const isContinueGenerating = isGenerating && currentGenerationAction === 'continue';
    const isDescriptionGenerating = isGenerating && currentGenerationAction === 'description';
    const isStyleGenerating = isGenerating && currentGenerationAction === 'style';
    const isShortenGenerating = isGenerating && currentGenerationAction === 'shorten';
    const isImproving = isGenerating && currentGenerationAction === 'improve';
    const isAnalyzing = isGenerating && currentGenerationAction === 'critique';
    const isFixingWeaknesses = isGenerating && currentGenerationAction === 'fixWeaknesses';
    const isFixingCharacter = isGenerating && currentGenerationAction === 'fixCharacter';
    const chapterLogs = selectedChapterId ? improvementLogs[selectedChapterId] || [] : [];

    // 生成中のメッセージを取得
    const getGeneratingMessage = () => {
        if (isFullDraftGenerating) return '章全体を生成中';
        if (isContinueGenerating) return '続きを生成中';
        if (isDescriptionGenerating) return '描写を強化中';
        if (isStyleGenerating) return '文体を調整中';
        if (isShortenGenerating) return '文章を短縮中';
        if (isImproving) return '章全体を改善中';
        if (isAnalyzing) return '弱点を特定中';
        if (isFixingWeaknesses) return '選択した弱点を修正中';
        if (isFixingCharacter) return 'キャラクター情報のブレを修正中';
        return 'AI生成中';
    };

    const panelTabs: { id: PanelTab; label: string; hint: string }[] = [
        { id: 'style', label: '文体', hint: '人称・硬さ・トーン・文体見本（作品全体に効く）' },
        { id: 'generate', label: '下書きの指示', hint: 'カスタムプロンプトと、AIに渡す資料' },
        { id: 'finish', label: '章をまとめて直す', hint: '章全体の改善・弱点の修正・描写強化など' },
        ...(onOpenNarrativeState ? [{ id: 'narrative' as const, label: '物語状態', hint: '前の章までの確定した状態' }] : []),
        { id: 'history', label: '履歴', hint: 'この章の版を保存・比べる・戻す' },
        ...(aiLogs.length > 0 ? [{ id: 'logs' as const, label: `AIログ ${aiLogs.length}`, hint: 'AIに送った指示と返事の記録' }] : []),
    ];

    return (
        <div className={tabbed ? 'space-y-3' : 'space-y-4'}>
            {/* 新UI：機能ごとのタブ。押したタブだけを開き、もう一度押すと閉じる */}
            {tabbed && (
                <div className="flex flex-wrap items-center gap-1.5 font-['Noto_Sans_JP']">
                    <span className="mr-1 text-sm font-bold text-gray-900 dark:text-white">この章のAI</span>
                    {panelTabs.map((tab) => {
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                title={tab.hint}
                                aria-pressed={active}
                                onClick={() => setActiveTab(active ? null : tab.id)}
                                className={`px-2.5 py-1 rounded-full border text-xs transition-colors ${active
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                    {activeTab && (
                        <button
                            type="button"
                            onClick={() => setActiveTab(null)}
                            className="ml-auto inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                        >
                            <ChevronUp className="h-3.5 w-3.5" />
                            閉じる
                        </button>
                    )}
                </div>
            )}
            {tabbed && activeTab && (
                <p className="-mt-1 text-[11px] text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
                    {panelTabs.find((t) => t.id === activeTab)?.hint}
                </p>
            )}

            {/* AI生成中のローディングインジケーター */}
            {isGenerating && (
                <AILoadingIndicator
                    message={getGeneratingMessage()}
                    estimatedTime={60}
                    variant="inline"
                    cancellable={true}
                    onCancel={handleCancelGeneration}
                />
            )}

            {/* AIプロバイダー障害時フォールバックアラート */}
            <AIProviderAlert
                error={fallbackState.error}
                isFallbackAvailable={fallbackState.isFallbackAvailable}
                isCheckingFallback={fallbackState.isCheckingFallback}
                onSwitchToLocal={retryFallback}
                onRetry={() => {
                    dismissError();
                    void handleGenerateAllChapters();
                }}
                onDismiss={dismissError}
                onOpenSettings={() => window.dispatchEvent(new CustomEvent('openAISettings'))}
            />

            {/* 章選択UI（タブ表示では左の章レールが受け持つ） */}
            {!tabbed && currentProject.chapters.length > 0 && (
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-200 dark:border-blue-800 p-4">
                    {/* 選択中の章情報表示 */}
                    {selectedChapterId && currentChapter && (
                        <div className="mb-3 pb-3 border-b border-blue-200 dark:border-blue-800">
                            <div className="text-sm font-semibold text-indigo-900 dark:text-indigo-100 font-['Noto_Sans_JP']">
                                {currentChapter.title}
                            </div>
                            <div className="text-xs text-indigo-600 dark:text-indigo-300 font-['Noto_Sans_JP'] mt-1">
                                {draft.length.toLocaleString()} 文字
                            </div>
                        </div>
                    )}
                    <label className="block text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2">
                        章を選択
                    </label>
                    <select
                        value={selectedChapterId || ''}
                        onChange={(e) => handleChapterChange(e.target.value || null)}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white font-['Noto_Sans_JP'] focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                        <option value="">章を選択してください</option>
                        {currentProject.chapters.map((chapter) => (
                            <option key={chapter.id} value={chapter.id}>
                                {chapter.title}
                            </option>
                        ))}
                    </select>
                </div>
            )}

            {selectedChapterId && currentChapter ? (
                <>

                    {/* 文体設定セクション */}
                    <div className={!isShown('style') ? 'hidden' : tabbed ? '' : 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 p-4'}>
                        <button
                            onClick={() => toggleSection('style')}
                            className={tabbed ? 'hidden' : 'w-full flex items-center justify-between mb-3'}
                        >
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                <Edit3 className="h-4 w-4 mr-2 text-indigo-500" />
                                文体設定
                            </h3>
                            {expandedSections.has('style') ? (
                                <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                        </button>

                        {isOpen('style') && (
                            <WritingStyleSettings compact={tabbed} />
                        )}
                    </div>

                    {/* 章全体の生成セクション */}
                    <div className={!isShown('generate') ? 'hidden' : tabbed ? '' : 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 p-4'}>
                        <button
                            onClick={() => toggleSection('generate')}
                            className={tabbed ? 'hidden' : 'w-full flex items-center justify-between mb-3'}
                        >
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                <Sparkles className="h-4 w-4 mr-2 text-emerald-500" />
                                章全体の生成
                            </h3>
                            {expandedSections.has('generate') ? (
                                <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                        </button>

                        {isOpen('generate') && (
                            <div className="space-y-3">
                                <p className="text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                                    {tabbed
                                        ? 'ここで決めた指示と資料は、章の見出しの「AIで下書き…」で使われます。'
                                        : '選択中の章をベースに長文ドラフトを生成します。'}
                                </p>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowCustomPromptModal(true)}
                                        className="px-3 py-1.5 rounded-lg border border-purple-300 text-sm text-purple-600 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/40 font-['Noto_Sans_JP'] transition-colors"
                                    >
                                        カスタムプロンプト
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowContextSettingsModal(true)}
                                        className="p-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                                        title="コンテキスト設定"
                                        aria-label="コンテキスト設定"
                                    >
                                        <SlidersHorizontal className="h-4 w-4" />
                                    </button>
                                    {tabbed && (
                                        <span className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">← AIに渡す資料（用語・相関図・世界観・年表）</span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleAIGenerate}
                                    disabled={isGenerating || !selectedChapterId}
                                    className={`${tabbed ? 'hidden ' : ''}w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-semibold font-['Noto_Sans_JP'] transition-all ${isFullDraftGenerating
                                        ? 'bg-emerald-200/70 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-200'
                                        : 'bg-gradient-to-r from-emerald-500 to-green-600 text-white hover:from-emerald-600 hover:to-green-700'
                                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                                >
                                    <Sparkles
                                        className={`h-4 w-4 ${isFullDraftGenerating ? 'animate-spin' : ''}`}
                                    />
                                    <span>{isFullDraftGenerating ? 'AIが執筆中…' : 'AI章執筆を実行'}</span>
                                </button>
                            </div>
                        )}
                    </div>

                    {/* 物語状態セクション（前章までの確定状態をこの章の生成に引き継ぐ） */}
                    {onOpenNarrativeState && isShown('narrative') && (
                        <NarrativeStatusSection
                            chapterId={selectedChapterId}
                            expanded={isOpen('narrative')}
                            onToggle={() => (tabbed ? setActiveTab(null) : toggleSection('narrative'))}
                            onOpen={onOpenNarrativeState}
                        />
                    )}

                    {/* 章全体の改善セクション */}
                    <div className={!isShown('improve') ? 'hidden' : tabbed ? '' : 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 p-4'}>
                        <button
                            onClick={() => toggleSection('improve')}
                            className={tabbed ? 'w-full flex items-center mb-2 pointer-events-none [&>svg]:hidden' : 'w-full flex items-center justify-between mb-3'}
                        >
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                <Sparkles className="h-4 w-4 mr-2 text-indigo-500" />
                                章全体の改善
                            </h3>
                            {expandedSections.has('improve') ? (
                                <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                        </button>

                        {isOpen('improve') && (
                            <div className={tabbed ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2'}>
                                <button
                                    type="button"
                                    onClick={handleChapterImprovement}
                                    disabled={isGenerating || !hasDraft}
                                    className="w-full p-3 text-left bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:from-indigo-100 hover:to-purple-100 dark:hover:from-indigo-900/30 dark:hover:to-purple-900/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <div className="font-semibold text-gray-900 dark:text-white text-xs font-['Noto_Sans_JP']">
                                                章全体改善
                                            </div>
                                            <div className="text-[11px] text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] mt-0.5">
                                                {isImproving ? 'AIが描写と文体を総合的に改善しています…' : '描写強化＋文体調整を同時に実行'}
                                            </div>
                                        </div>
                                        <Sparkles className={`h-3 w-3 ${isImproving ? 'text-indigo-500 animate-spin' : 'text-indigo-500/70'}`} />
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleAnalyzeWeaknesses}
                                    disabled={isGenerating || !hasDraft}
                                    className="w-full p-3 text-left bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border border-amber-200 dark:border-amber-800 rounded-lg hover:from-amber-100 hover:to-orange-100 dark:hover:from-amber-900/30 dark:hover:to-orange-900/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <div className="font-semibold text-gray-900 dark:text-white text-xs font-['Noto_Sans_JP']">
                                                弱点特定と修正ループ
                                            </div>
                                            <div className="text-[11px] text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] mt-0.5">
                                                {isAnalyzing ? '弱点を特定中...' : isFixingWeaknesses ? '選択した弱点を修正中...' : '批評→選択→改訂のプロセスで改善'}
                                            </div>
                                        </div>
                                        <Sparkles className={`h-3 w-3 ${isAnalyzing || isFixingWeaknesses ? 'text-amber-500 animate-spin' : 'text-amber-500/70'}`} />
                                    </div>
                                </button>

                                {chapterLogs.length > 0 && (
                                    <div className="col-span-full mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                                        <div className="flex items-center justify-between mb-2">
                                            <h5 className="text-xs font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
                                                改善ログ ({chapterLogs.length}件)
                                            </h5>
                                            <button
                                                type="button"
                                                onClick={() => setIsImprovementLogModalOpen(true)}
                                                className="text-xs text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 font-['Noto_Sans_JP'] underline"
                                            >
                                                詳細を表示
                                            </button>
                                        </div>
                                        <div className="text-[11px] text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                                            最新: {formatTimestamp(chapterLogs[0].timestamp)}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* 個別機能セクション */}
                    <div className={!isShown('individual') ? 'hidden' : tabbed ? '' : 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 p-4'}>
                        <button
                            onClick={() => toggleSection('individual')}
                            className={tabbed ? 'w-full flex items-center mb-2 pointer-events-none [&>svg]:hidden' : 'w-full flex items-center justify-between mb-3'}
                        >
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                <FileText className="h-4 w-4 mr-2 text-blue-500" />
                                個別機能
                            </h3>
                            {expandedSections.has('individual') ? (
                                <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                        </button>

                        {isOpen('individual') && (
                            <div className={tabbed ? 'grid grid-cols-2 lg:grid-cols-5 gap-2' : 'grid grid-cols-1 gap-2'}>
                                <ActionButton
                                    title="続きを生成"
                                    description={isContinueGenerating ? 'AIが文章の続きを生成しています…' : '文章の続きを提案'}
                                    isBusy={isContinueGenerating}
                                    disabled={isGenerating || !hasDraft}
                                    onClick={handleContinueGeneration}
                                />
                                <ActionButton
                                    title="描写強化"
                                    description={isDescriptionGenerating ? 'AIが描写を細部まで磨いています…' : '情景を詳しく'}
                                    isBusy={isDescriptionGenerating}
                                    disabled={isGenerating || !hasDraft}
                                    onClick={handleDescriptionEnhancement}
                                />
                                <ActionButton
                                    title="文体調整"
                                    description={isStyleGenerating ? 'AIが文体を整えています…' : '読みやすく'}
                                    isBusy={isStyleGenerating}
                                    disabled={isGenerating || !hasDraft}
                                    onClick={handleStyleAdjustment}
                                />
                                <ActionButton
                                    title="文章短縮"
                                    description={isShortenGenerating ? 'AIが文章を凝縮しています…' : '簡潔にまとめる'}
                                    isBusy={isShortenGenerating}
                                    disabled={isGenerating || !hasDraft}
                                    onClick={handleShortenText}
                                />
                                <ActionButton
                                    title="キャラ整合性修正"
                                    description={isFixingCharacter ? 'AIがキャラクター情報の矛盾を修正しています…' : 'キャラ設定の不一致を修正'}
                                    isBusy={isFixingCharacter}
                                    disabled={isGenerating || !hasDraft}
                                    onClick={handleFixCharacterInconsistencies}
                                />
                            </div>
                        )}
                    </div>

                    {/* 履歴管理セクション */}
                    <div className={!isShown('history') ? 'hidden' : tabbed ? '' : 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 p-4'}>
                        <button
                            onClick={() => toggleSection('history')}
                            className={tabbed ? 'hidden' : 'w-full flex items-center justify-between mb-3'}
                        >
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                <Save className="h-4 w-4 mr-2 text-emerald-500" />
                                履歴管理
                            </h3>
                            {expandedSections.has('history') ? (
                                <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                        </button>

                        {isOpen('history') && (
                            <div className="space-y-4">
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h4 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP']">差分履歴</h4>
                                        <p className="text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                                            現在の草案と過去のスナップショットを比較し復元します。
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleManualHistorySnapshot}
                                        disabled={!selectedChapterId}
                                        className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 transition-colors text-xs font-semibold font-['Noto_Sans_JP'] disabled:opacity-60 disabled:cursor-not-allowed"
                                    >
                                        <Save className="h-4 w-4" />
                                        現在の状態を保存
                                    </button>
                                </div>

                                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                    {historyEntries.length > 0 ? (
                                        historyEntries.map((entry) => {
                                            const preview =
                                                entry.content && entry.content.trim().length > 0
                                                    ? `${entry.content.replace(/\s+/g, ' ').slice(0, 50)}${entry.content.length > 50 ? '…' : ''}`
                                                    : '（空の草案）';
                                            const isActive = selectedHistoryEntryId === entry.id;

                                            return (
                                                <div
                                                    key={entry.id}
                                                    className={`group relative w-full px-3 py-2 rounded-lg border transition-all duration-150 font-['Noto_Sans_JP'] ${isActive
                                                        ? 'border-emerald-400 bg-emerald-50/80 dark:border-emerald-500 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-100'
                                                        : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'
                                                        }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedHistoryEntryId(entry.id)}
                                                        className="w-full text-left pr-8"
                                                    >
                                                        <div className="flex items-center justify-between text-xs mb-1">
                                                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${HISTORY_BADGE_CLASSES[entry.type]}`}>
                                                                {entry.label}
                                                            </span>
                                                            <span className="text-gray-500 dark:text-gray-400 text-[10px]">{formatTimestamp(entry.timestamp)}</span>
                                                        </div>
                                                        <div className="text-[11px] text-gray-500 dark:text-gray-400">{preview}</div>
                                                    </button>
                                                    <div className="absolute top-2 right-2 flex items-center space-x-1">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleViewHistoryDetail(entry);
                                                            }}
                                                            className="p-1.5 rounded-md bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-emerald-200 dark:hover:bg-emerald-900/50"
                                                            title="詳細を見る"
                                                            aria-label="詳細を見る"
                                                        >
                                                            <Eye className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setDeletingHistoryEntryId(entry.id);
                                                            }}
                                                            className="p-1.5 rounded-md bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-200 dark:hover:bg-red-900/50"
                                                            title="履歴を削除"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP'] text-center py-4">履歴はまだありません</div>
                                    )}
                                </div>

                                {selectedHistoryEntryId && (
                                    <div className="space-y-3">
                                        <button
                                            type="button"
                                            onClick={handleRestoreHistoryEntry}
                                            disabled={!hasHistoryDiff}
                                            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm rounded-lg border-2 border-emerald-500 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-colors font-semibold font-['Noto_Sans_JP'] disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <RotateCcw className="h-4 w-4" />
                                            このバージョンに復元
                                        </button>

                                        {hasHistoryDiff && (
                                            <div className="border border-gray-200 dark:border-gray-700 rounded-lg max-h-48 overflow-y-auto bg-gray-50 dark:bg-gray-900/40">
                                                {historyDiffSegments.map((segment, index) => {
                                                    const diffClass = segment.added
                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                                                        : segment.removed
                                                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                                                            : 'text-gray-800 dark:text-gray-100';
                                                    const prefix = segment.added ? '+ ' : segment.removed ? '- ' : '  ';
                                                    return (
                                                        <div key={`${index}-${segment.value}`} className={diffClass}>
                                                            <pre className="whitespace-pre-wrap px-3 py-1 text-xs font-mono">{`${prefix}${segment.value || ''}`}</pre>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* AIログセクション */}
                    {aiLogs.length > 0 && isShown('logs') && (
                        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 overflow-hidden">
                            <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                    <FileText className="h-4 w-4 mr-2 text-ai-500" />
                                    AIログ
                                </h3>
                            </div>
                            <div className="max-h-64 overflow-y-auto">
                                <AILogPanel
                                    logs={aiLogs}
                                    onCopyLog={(log) => {
                                        const typeLabels: Record<string, string> = {
                                            generateSingle: '章生成',
                                            continue: '続き生成',
                                        };
                                        const typeLabel = typeLabels[log.type] || log.type;
                                        const logText = `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}
${log.chapterId ? `章ID: ${log.chapterId}\n` : ''}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】\n${log.error}` : ''}`;
                                        navigator.clipboard.writeText(logText);
                                        showSuccess('ログをクリップボードにコピーしました');
                                    }}
                                    onDownloadLogs={async () => {
                                        const typeLabels: Record<string, string> = {
                                            generateSingle: '章生成',
                                            continue: '続き生成',
                                        };
                                        const logsText = aiLogs.map(log => {
                                            const typeLabel = typeLabels[log.type] || log.type;
                                            return `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}
${log.chapterId ? `章ID: ${log.chapterId}\n` : ''}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】
${log.error}` : ''}

${'='.repeat(80)}`;
                                        }).join('\n\n');

                                        const filename = `draft_ai_logs_${selectedChapterId || 'all'}_${new Date().toISOString().split('T')[0]}.txt`;
                                        const result = await exportFile({
                                            filename,
                                            content: logsText,
                                            mimeType: 'text/plain',
                                            title: '章生成AIログ',
                                        });

                                        if (result.success) {
                                            showSuccess('ログをダウンロードしました');
                                        }
                                    }}
                                    typeLabels={{
                                        generateSingle: '章生成',
                                        continue: '続き生成',
                                    }}
                                    compact={true}
                                />
                            </div>
                        </div>
                    )}
                </>
            ) : tabbed ? null : (
                <div className="space-y-4">
                    {currentProject.chapters.length === 0 ? (
                        <div className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] text-center py-4">
                            <p>章が設定されていません。章立てステップで章を作成してください。</p>
                        </div>
                    ) : (
                        <>
                            {/* 全章一括生成セクション */}
                            <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 p-6">
                                <div className="text-center mb-4">
                                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2 flex items-center justify-center">
                                        <Sparkles className="h-5 w-5 mr-2 text-indigo-500" />
                                        全章一括作成
                                    </h3>
                                    <p className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                                        全{currentProject.chapters.length}章の草案を一度に生成します
                                    </p>
                                </div>

                                {/* 一括生成は2章目以降で品質が落ちやすいため、章ごとの生成へ誘導する */}
                                <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3">
                                    <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                    <p className="text-xs text-amber-800 dark:text-amber-200 font-['Noto_Sans_JP'] leading-relaxed">
                                        一括生成は、章ごとの個別生成にくらべて後半の章ほど品質が下がる傾向があります。全体の下書きを一気に用意したいときに向いた機能です。仕上げは章を選んでからの生成をおすすめします。
                                    </p>
                                </div>

                                {/* 生成中のローディングインジケーター */}
                                {isGeneratingAllChapters && (
                                    <div className="mb-4">
                                        <AILoadingIndicator
                                            message={generationStatus || '全章を生成中...'}
                                            estimatedTime={600}
                                            variant="inline"
                                            cancellable={true}
                                            onCancel={handleCancelAllChaptersGeneration}
                                        />

                                        {/* 進捗表示 */}
                                        {generationProgress.total > 0 && (
                                            <div className="mt-3">
                                                <div className="flex items-center justify-between text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] mb-1">
                                                    <span>進捗</span>
                                                    <span>{generationProgress.current} / {generationProgress.total} 章</span>
                                                </div>
                                                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                                                    <div
                                                        className="bg-gradient-to-r from-indigo-500 to-purple-600 h-2 rounded-full transition-all duration-300"
                                                        style={{ width: `${(generationProgress.current / generationProgress.total) * 100}%` }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {/* 章ごとの進捗リスト */}
                                        {chapterProgressList.length > 0 && (
                                            <div className="mt-4 max-h-48 overflow-y-auto space-y-1">
                                                {chapterProgressList.map((chapterProgress) => {
                                                    const statusColors = {
                                                        pending: 'text-gray-400 dark:text-gray-500',
                                                        generating: 'text-indigo-600 dark:text-indigo-400',
                                                        completed: 'text-emerald-600 dark:text-emerald-400',
                                                        error: 'text-red-600 dark:text-red-400',
                                                    };
                                                    const statusIcons = {
                                                        pending: '○',
                                                        generating: '⟳',
                                                        completed: '✓',
                                                        error: '✗',
                                                    };
                                                    return (
                                                        <div
                                                            key={chapterProgress.chapterId}
                                                            className={`flex items-center text-xs font-['Noto_Sans_JP'] ${statusColors[chapterProgress.status]}`}
                                                        >
                                                            <span className="mr-2">{statusIcons[chapterProgress.status]}</span>
                                                            <span className={chapterProgress.status === 'generating' ? 'font-semibold' : ''}>
                                                                {chapterProgress.chapterTitle}
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* 全章一括生成ボタン */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!isConfigured) {
                                            handleError(
                                                new Error('AI設定が必要です'),
                                                'AI設定',
                                                {
                                                    title: 'AI設定が必要',
                                                    duration: 7000,
                                                }
                                            );
                                            return;
                                        }
                                        if (!currentProject || currentProject.chapters.length === 0) {
                                            showWarning('章が設定されていません。章立てステップで章を作成してから実行してください。', 7000, {
                                                title: '章が設定されていません',
                                            });
                                            return;
                                        }
                                        setShowGenerateAllChaptersConfirm(true);
                                    }}
                                    disabled={isGeneratingAllChapters || !isConfigured}
                                    className={`w-full flex items-center justify-center gap-2 px-6 py-4 rounded-xl text-base font-semibold font-['Noto_Sans_JP'] transition-all ${isGeneratingAllChapters
                                        ? 'bg-gray-300 dark:bg-gray-600 text-gray-500 dark:text-gray-400 cursor-not-allowed'
                                        : 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white hover:from-indigo-600 hover:to-purple-700 shadow-lg hover:shadow-xl transform hover:scale-[1.02]'
                                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                                >
                                    {isGeneratingAllChapters ? (
                                        <>
                                            <Sparkles className="h-5 w-5 animate-spin" />
                                            <span>生成中...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Sparkles className="h-5 w-5" />
                                            <span>全章一括生成を実行</span>
                                        </>
                                    )}
                                </button>

                                {!isConfigured && (
                                    <p className="text-xs text-amber-600 dark:text-amber-400 font-['Noto_Sans_JP'] text-center mt-2">
                                        AI設定が必要です
                                    </p>
                                )}
                            </div>

                            {/* 全章一括生成ログセクション */}
                            {allChaptersLogs.length > 0 && (
                                <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 overflow-hidden">
                                    <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] flex items-center">
                                                <FileText className="h-4 w-4 mr-2 text-indigo-500" />
                                                全章生成ログ ({allChaptersLogs.length}件)
                                            </h3>
                                            <button
                                                type="button"
                                                onClick={loadAllChaptersLogs}
                                                className="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 font-['Noto_Sans_JP']"
                                            >
                                                更新
                                            </button>
                                        </div>
                                    </div>
                                    <div className="max-h-64 overflow-y-auto">
                                        <AILogPanel
                                            logs={allChaptersLogs}
                                            onCopyLog={(log) => {
                                                const typeLabels: Record<string, string> = {
                                                    generateFull: '全章一括生成',
                                                };
                                                const typeLabel = typeLabels[log.type] || log.type;
                                                const logText = `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】\n${log.error}` : ''}`;
                                                navigator.clipboard.writeText(logText);
                                                showSuccess('ログをクリップボードにコピーしました');
                                            }}
                                            onDownloadLogs={async () => {
                                                const typeLabels: Record<string, string> = {
                                                    generateFull: '全章一括生成',
                                                };
                                                const logsText = allChaptersLogs.map(log => {
                                                    const typeLabel = typeLabels[log.type] || log.type;
                                                    return `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】
${log.error}` : ''}

${'='.repeat(80)}`;
                                                }).join('\n\n');

                                                const filename = `all_chapters_ai_logs_${currentProject?.id || 'all'}_${new Date().toISOString().split('T')[0]}.txt`;
                                                const result = await exportFile({
                                                    filename,
                                                    content: logsText,
                                                    mimeType: 'text/plain',
                                                    title: '全章生成AIログ',
                                                });

                                                if (result.success) {
                                                    showSuccess('ログをダウンロードしました');
                                                }
                                            }}
                                            typeLabels={{
                                                generateFull: '全章一括生成',
                                            }}
                                            compact={true}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] text-center py-2">
                                <p>章を選択すると個別のAIアシスト機能が利用できます。</p>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* カスタムプロンプトモーダル */}
            <CustomPromptModal
                isOpen={showCustomPromptModal}
                customPrompt={customPrompt}
                useCustomPrompt={useCustomPrompt}
                onClose={() => setShowCustomPromptModal(false)}
                onCustomPromptChange={setCustomPrompt}
                onUseCustomPromptChange={setUseCustomPrompt}
                onReset={() => {
                    setCustomPrompt('');
                    setUseCustomPrompt(false);
                }}
            />

            {/* コンテキスト設定モーダル */}
            <ContextSettingsModal
                isOpen={showContextSettingsModal}
                contextSettings={contextSettings}
                charCounts={getContextCharCounts()}
                onClose={() => setShowContextSettingsModal(false)}
                onSettingsChange={setContextSettings}
                onReset={() => setContextSettings(DEFAULT_CONTEXT_SETTINGS)}
            />

            {/* 改善ログモーダル */}
            <ImprovementLogModal
                isOpen={isImprovementLogModalOpen}
                chapterTitle={currentChapter?.title || null}
                logs={chapterLogs}
                selectedLogId={selectedImprovementLogId}
                onClose={() => setIsImprovementLogModalOpen(false)}
                onSelectLog={setSelectedImprovementLogId}
            />

            {/* 確認ダイアログ - 履歴削除 */}
            <ConfirmDialog
                isOpen={deletingHistoryEntryId !== null}
                onClose={() => setDeletingHistoryEntryId(null)}
                onConfirm={() => {
                    if (deletingHistoryEntryId) {
                        handleDeleteHistoryEntry(deletingHistoryEntryId);
                        setDeletingHistoryEntryId(null);
                    }
                }}
                title="この履歴を削除しますか？"
                message=""
                type="warning"
                confirmLabel="削除"
            />

            {/* 履歴詳細モーダル */}
            <HistoryViewerModal
                isOpen={viewingHistoryEntry !== null}
                onClose={handleCloseHistoryModal}
                entry={viewingHistoryEntry}
                entries={historyEntries}
                currentIndex={viewingHistoryIndex ?? undefined}
                onNavigate={handleNavigateHistory}
                diffSegments={viewingHistoryDiffSegments.length > 0 ? viewingHistoryDiffSegments : undefined}
                currentDraft={draft}
            />

            {/* 確認ダイアログ - 全章生成 */}
            <ConfirmDialog
                isOpen={showGenerateAllChaptersConfirm}
                onClose={() => setShowGenerateAllChaptersConfirm(false)}
                onConfirm={() => {
                    handleGenerateAllChapters();
                    setShowGenerateAllChaptersConfirm(false);
                }}
                title={
                    settings.provider === 'local'
                        ? '非ローカルLLMの使用を推奨します'
                        : '全章生成を実行しますか？'
                }
                message={
                    settings.provider === 'local'
                        ? '全章生成には非ローカルLLM（OpenAI、Anthropic等）の使用を強く推奨します。\n\n理由：\n• 一貫性のある長文生成\n• キャラクター設定の維持\n• 物語の流れの統一\n• 高品質な文章生成\n\n続行しますか？'
                        : `全${currentProject?.chapters.length || 0}章の草案を一括生成します。\n\n⚠️ 重要な注意事項：\n• 生成には5-15分程度かかる場合があります\n• ネットワーク状況により失敗する可能性があります\n• 既存の章草案は上書きされます\n• 生成中はページを閉じないでください\n\n実行しますか？`
                }
                type={settings.provider === 'local' ? 'warning' : 'info'}
                confirmLabel="実行"
            />
            {/* 弱点選択モーダル */}
            <CritiqueSelectionModal
                isOpen={showCritiqueModal}
                onClose={() => setShowCritiqueModal(false)}
                onConfirm={handleApplyFixes}
                weaknesses={critiqueWeaknesses}
                critiqueSummary={critiqueSummary}
                isFixing={isFixingWeaknesses}
            />
            {/* AI提案の差分プレビュー */}

        </div>
    );
};

interface ActionButtonProps {
    title: string;
    description: string;
    isBusy: boolean;
    disabled: boolean;
    onClick: () => void;
}

const ActionButton: React.FC<ActionButtonProps> = ({ title, description, isBusy, disabled, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="p-2.5 text-left bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-800 rounded-lg hover:from-green-100 hover:to-emerald-100 dark:hover:from-green-900/30 dark:hover:to-emerald-900/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
    >
        <div className="flex items-center justify-between">
            <div>
                <div className="font-semibold text-gray-900 dark:text-white text-xs font-['Noto_Sans_JP']">
                    {title}
                </div>
                <div className={`text-[11px] font-['Noto_Sans_JP'] mt-0.5 ${isBusy ? 'text-emerald-600 dark:text-emerald-300' : 'text-gray-600 dark:text-gray-400'
                    }`}>
                    {description}
                </div>
            </div>
            <Sparkles className={`h-3 w-3 ${isBusy ? 'text-emerald-500 animate-spin' : 'text-emerald-500/70'}`} />
        </div>
    </button>
);

