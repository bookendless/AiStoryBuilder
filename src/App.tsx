import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { ToolsSidebar } from './components/ToolsSidebar';
import { HomePage } from './components/HomePage';
// ステップコンポーネントは遅延読み込み（メモリ最適化）
import {
  CharacterStepWithSuspense as CharacterStep,
  PlotStep1WithSuspense as PlotStep1,
  PlotStep2WithSuspense as PlotStep2,
  PlotStationWithSuspense as PlotStation,
  SynopsisStationWithSuspense as SynopsisStation,
  CastStationWithSuspense as CastStation,
  SeedStationWithSuspense as SeedStation,
  ReviewStationWithSuspense as ReviewStation,
  ExportStationWithSuspense as ExportStation,
  SynopsisStepWithSuspense as SynopsisStep,
  ChapterStepWithSuspense as ChapterStep,
  DraftStepWithSuspense as DraftStep,
  ReviewStepWithSuspense as ReviewStep,
  ExportStepWithSuspense as ExportStep,
} from './components/LazyComponents';
import { ProjectProvider, Step, ProjectErrorNotifier } from './contexts/ProjectContext';
import { useProject } from './contexts/useProject';
import { AIProvider } from './contexts/AIContext';
import { GenerationProvider } from './contexts/GenerationContext';
import { GenerationStatusIndicator } from './components/common/GenerationStatusIndicator';
import { PendingResultProvider } from './contexts/PendingResultContext';
import { PendingResultModal } from './components/common/PendingResultModal';
import { PreemptiveGenerationManager } from './components/preemptive/PreemptiveGenerationManager';
import { RecapGate } from './components/RecapGate';
import { ToastProvider } from './components/Toast';
import { useToast } from './components/useToast';
import { OfflineNotifier } from './components/OfflineNotifier';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { setSecurityHeaders } from './utils/securityUtils';
import { useGlobalShortcuts } from './hooks/useKeyboardNavigation';
import { useErrorHandler } from './hooks/useErrorHandler';
import { ShortcutHelpModal } from './components/ShortcutHelpModal';
import { RouteNav } from './components/station/RouteNav';
import { ShelfDock } from './components/station/ShelfDock';
import { GO_STEP_EVENT } from './components/station/stationModel';
import { useNewUi } from './constants/newUi';
import { Onboarding } from './components/Onboarding';
import { MobileMenu } from './components/MobileMenu';
import { databaseService } from './services/databaseService';
import { useBreakpoint } from './hooks/useMediaQuery';
import { useMemoryWarning } from './hooks/useMemoryMonitor';
import { RecoveryDialog } from './components/RecoveryDialog';
import { hasRecoveryData, RecoveryData, mergeRecoveryData } from './services/crashRecoveryService';
import { BackButtonProvider } from './contexts/BackButtonContext';
import { useOverlayBackHandler } from './contexts/useOverlayBackHandler';

// Step型はProjectContextから再エクスポート（後方互換性のため）
export type { Step };

function App() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cleanupInterval: ReturnType<typeof setInterval> | undefined;

    const initializeApp = async () => {
      try {
        // セキュリティヘッダーの設定
        setSecurityHeaders();

        // データ移行（初回のみ）
        const migrationDone = localStorage.getItem('historyMigrationDone');
        if (!migrationDone) {
          try {
            const result = await databaseService.migrateHistoryFromLocalStorage();
            if (result.migrated > 0) {
              console.log(`履歴データ移行完了: ${result.migrated}件`);
              localStorage.setItem('historyMigrationDone', 'true');
            }
          } catch (error) {
            console.error('履歴データ移行エラー:', error);
          }
        }

        // データベーススキーマの確認と再作成（必要に応じて）
        // 注意: これは開発中のみ有効。本番環境では削除するか、より安全な方法を実装
        try {
          // データベースが正しく初期化されているか確認
          await databaseService.getSettings();
        } catch (error) {
          console.error('データベース初期化エラー。ブラウザの開発者ツールでIndexedDBをクリアしてください:', error);
        }

        // 古いデータの自動クリーンアップ
        try {
          await databaseService.cleanupExpiredHistoryEntries();
          await databaseService.cleanupExpiredAILogEntries();
        } catch (error) {
          console.error('データクリーンアップエラー:', error);
        }

        // 定期的なクリーンアップ（1日1回）
        cleanupInterval = setInterval(async () => {
          try {
            await databaseService.cleanupExpiredHistoryEntries();
            await databaseService.cleanupExpiredAILogEntries();
          } catch (error) {
            console.error('定期データクリーンアップエラー:', error);
          }
        }, 24 * 60 * 60 * 1000); // 24時間
      } catch (err) {
        console.error('アプリ初期化エラー:', err);
      } finally {
        setIsLoading(false);
      }
    };

    initializeApp();

    return () => {
      if (cleanupInterval !== undefined) clearInterval(cleanupInterval);
    };
  }, []);

  // ローディング状態
  if (isLoading) {
    return (
      <div
        className="min-h-screen bg-gradient-to-br from-unohana-50 via-unohana-100 to-unohana-200 dark:from-sumi-900 dark:via-sumi-800 dark:to-sumi-900 flex items-center justify-center"
        role="status"
        aria-live="polite"
        aria-label="アプリケーションを読み込み中"
      >
        <div className="text-center">
          <div
            className="animate-spin rounded-full h-12 w-12 border-b-2 border-ai-500 mx-auto mb-4"
            aria-hidden="true"
          ></div>
          <p className="text-sumi-600 dark:text-usuzumi-300 font-['Noto_Sans_JP']">読み込み中...</p>
        </div>
      </div>
    );
  }

  return (
    <BackButtonProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </BackButtonProvider>
  );
}

// ステップ変更時の自動保存を処理するコンポーネント
const StepChangeAutoSave: React.FC<{ currentStep: Step }> = ({ currentStep }) => {
  const { currentProject, updateProject } = useProject();
  const isInitialMount = useRef(true);
  const previousStepRef = useRef<Step>('home');

  useEffect(() => {
    // 初回マウント時はスキップ
    if (isInitialMount.current) {
      isInitialMount.current = false;
      previousStepRef.current = currentStep;
      return;
    }

    // ステップが実際に変更された場合のみ保存
    if (previousStepRef.current !== currentStep && currentProject) {
      const saveStepBeforeNavigation = async () => {
        try {
          // ホームに戻る場合：前のステップ（'home'以外）をcurrentStepとして保存
          if (currentStep === 'home' && previousStepRef.current !== 'home') {
            await updateProject({
              currentStep: previousStepRef.current as Exclude<Step, 'home'>,
            }, true); // 即座に保存
            console.log(`ステップ「${previousStepRef.current}」を記録しました（ホームに戻る前）`);
          }
          // 他のステップに移動する場合：現在のステップをcurrentStepとして保存
          else if (currentStep !== 'home') {
            await updateProject({
              currentStep: currentStep as Exclude<Step, 'home'>,
            }, true); // 即座に保存
            console.log(`ステップ「${currentStep}」を記録しました`);
          }
        } catch (error) {
          console.error('ステップ記録エラー:', error);
          // エラーが発生してもステップ移動は続行
        }
      };
      saveStepBeforeNavigation();
      previousStepRef.current = currentStep;
    }
  }, [currentStep, currentProject, updateProject]);

  return null;
};

/**
 * リカバリーダイアログのラッパー
 * ProjectContextの中で使用するため、別コンポーネントとして定義
 */
const RecoveryDialogWrapper: React.FC<{
  showDialog: boolean;
  onClose: () => void;
}> = ({ showDialog, onClose }) => {
  const { currentProject, updateProject, loadProject } = useProject();
  const { showSuccess, showError } = useToast();

  const handleRecover = async (data: RecoveryData): Promise<void> => {
    try {
      if (!data.projectId) {
        throw new Error('Recovery data is missing a project ID');
      }

      if (currentProject?.id === data.projectId) {
        const merged = mergeRecoveryData(currentProject, data);
        await updateProject(merged, true, data.projectId);
        showSuccess('データを復元しました', 5000);
        return;
      }

      const rawProject = await databaseService.loadProject(data.projectId);
      if (!rawProject) throw new Error('プロジェクトが見つかりません');
      const merged = mergeRecoveryData(rawProject, data);
      await loadProject(data.projectId);
      await updateProject(merged, true, data.projectId);
      showSuccess('プロジェクトを読み込み、データを復元しました', 5000);
    } catch (error) {
      console.error('[Recovery] 復元エラー:', error);
      showError('データの復元に失敗しました。リカバリーデータは保持されています。');
      throw error;
    }
  };


  const handleDiscard = () => {
    showSuccess('リカバリーデータを破棄しました', 3000);
  };

  return (
    <RecoveryDialog
      isOpen={showDialog}
      onRecover={handleRecover}
      onDiscard={handleDiscard}
      onClose={onClose}
    />
  );
};

const AppContent: React.FC = () => {
  const { handleError } = useErrorHandler();
  const { showWarning } = useToast();
  const [currentStep, setCurrentStep] = useState<Step>('home');
  // 新UIの右パネルなど、画面の別の場所から駅を移る
  useEffect(() => {
    const go = (e: Event) => setCurrentStep((e as CustomEvent<Step>).detail);
    window.addEventListener(GO_STEP_EVENT, go);
    return () => window.removeEventListener(GO_STEP_EVENT, go);
  }, []);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const breakpoint = useBreakpoint();
  const isDesktop = breakpoint === 'desktop';
  // サイドバーの折りたたみ状態をlocalStorageから読み込む（デフォルト: true = 折りたたみ）
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('sidebar-collapsed');
    return saved !== null ? saved === 'true' : true; // デフォルトで折りたたみ
  });
  const [isToolsSidebarCollapsed, setIsToolsSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('tools-sidebar-collapsed');
    return saved !== null ? saved === 'true' : true; // デフォルトで折りたたみ
  });
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingMode, setOnboardingMode] = useState<'full' | 'quick'>('quick');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileToolsMenuOpen, setIsMobileToolsMenuOpen] = useState(false);
  const [showRecoveryDialog, setShowRecoveryDialog] = useState(false);
  // 新UI（路線図ナビ＋駅ごとの道具パネル）。既定オフ・ヘッダーのメニューから切り替え
  const [newUi] = useNewUi();
  const toolsCollapsedBeforeShelf = useRef<boolean | null>(null);

  // 新UIでは右パネルが道具の入口なので、切り替えた時点で開いておく
  useEffect(() => {
    if (newUi) setIsToolsSidebarCollapsed(false);
  }, [newUi]);

  // ProjectContext用のエラー通知ハンドラー
  const errorNotifier: ProjectErrorNotifier = useMemo(() => ({
    notifyError: (error: unknown, context: string, options?: {
      title?: string;
      duration?: number;
      showDetails?: boolean;
      onRetry?: () => void;
    }) => {
      handleError(error, context, {
        title: options?.title,
        duration: options?.duration,
        showDetails: options?.showDetails,
        onRetry: options?.onRetry,
      });
    },
  }), [handleError]);

  // サイドバーの戻るボタン対応（ヘッダーのハンバーガーメニューで開いた時）
  useOverlayBackHandler(
    isMobileMenuOpen,
    () => {
      setIsMobileMenuOpen(false);
      setIsSidebarCollapsed(true);
    },
    'mobile-sidebar',
    10 // 低い優先度（他のモーダルより後に閉じる）
  );

  // ツールサイドバーの戻るボタン対応（ヘッダーのツールアイコンで開いた時）
  useOverlayBackHandler(
    isMobileToolsMenuOpen,
    () => {
      setIsMobileToolsMenuOpen(false);
      setIsToolsSidebarCollapsed(true);
    },
    'mobile-tools-sidebar',
    10 // 低い優先度
  );

  // ショートカットヘルプモーダルの戻るボタン対応
  useOverlayBackHandler(
    showShortcutHelp,
    () => setShowShortcutHelp(false),
    'shortcut-help-modal',
    50 // 中程度の優先度
  );

  // オンボーディングの戻るボタン対応
  useOverlayBackHandler(
    showOnboarding,
    () => setShowOnboarding(false),
    'onboarding-modal',
    50
  );

  // リカバリーダイアログの戻るボタン対応
  useOverlayBackHandler(
    showRecoveryDialog,
    () => setShowRecoveryDialog(false),
    'recovery-dialog',
    100 // 高い優先度
  );

  // メモリ使用量の監視（モバイル安定化）
  useMemoryWarning(70, 85);

  // ローカルLLMでプロンプトが切り詰められた際の警告通知（連続実行時のスパムを抑制）
  const lastTruncationToastRef = useRef(0);
  useEffect(() => {
    const handlePromptTruncated = (e: Event) => {
      // 直近30秒以内に通知済みなら抑制（反復推敲での重複トーストを防ぐ）
      const now = Date.now();
      if (now - lastTruncationToastRef.current < 30000) return;
      lastTruncationToastRef.current = now;

      const detail = (e as CustomEvent<{ originalLength: number; maxLength: number; adjustable?: boolean }>).detail;
      // adjustable=true（ローカルLLMのコンテキスト長）は設定で調整可能なので案内する。
      // adjustable=false（機能側の固定cap）は「最大プロンプト長」設定では変えられないため案内しない。
      const adviceText = detail.adjustable
        ? 'AI設定の「最大プロンプト長」で調整できます。'
        : '長い章・多数のキャラクターなど、プロジェクトの情報量が上限を超えています。';
      showWarning(
        `プロンプトが長いため${detail.maxLength}文字に切り詰められました（元: ${detail.originalLength}文字）。内容の一部が反映されていない可能性があります。${adviceText}`,
        9000,
        { title: 'プロンプトを切り詰めました' }
      );
    };
    window.addEventListener('ai:prompt-truncated', handlePromptTruncated);
    return () => window.removeEventListener('ai:prompt-truncated', handlePromptTruncated);
  }, [showWarning]);

  // 起動時のリカバリーデータチェック
  useEffect(() => {
    if (hasRecoveryData()) {
      console.log('[App] リカバリーデータを検出');
      setShowRecoveryDialog(true);
    }
  }, []);

  // テーマの初期化
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
      setIsDarkMode(true);
      document.documentElement.classList.add('dark');
    }
  }, []);

  // サイドバーの折りたたみ状態をlocalStorageに保存
  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', String(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem('tools-sidebar-collapsed', String(isToolsSidebarCollapsed));
  }, [isToolsSidebarCollapsed]);

  // オンボーディングの初期化
  useEffect(() => {
    const onboardingCompleted = localStorage.getItem('onboarding-completed');
    if (!onboardingCompleted) {
      // 少し遅延させて表示（アプリの読み込み完了後）
      const timer = setTimeout(() => {
        setOnboardingMode('quick'); // 初回はクイックガイド
        setShowOnboarding(true);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, []);

  // オンボーディングの表示（再表示用）
  const handleShowOnboarding = (mode: 'full' | 'quick' = 'quick') => {
    setOnboardingMode(mode);
    setShowOnboarding(true);
  };

  const toggleTheme = () => {
    try {
      setIsDarkMode(!isDarkMode);
      if (!isDarkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('theme', 'light');
      }
    } catch (err) {
      console.error('テーマ切り替えエラー:', err);
    }
  };

  // モバイルメニューの開閉
  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
    // モバイルメニューを開くときはサイドバーを展開
    if (isMobileMenuOpen) {
      setIsSidebarCollapsed(true);
    } else {
      setIsSidebarCollapsed(false);
    }
  };

  // グローバルショートカットの登録
  useGlobalShortcuts(
    [
      {
        keys: 'ctrl+/',
        handler: () => setShowShortcutHelp(true),
        description: 'ショートカット一覧を表示',
      },
      {
        keys: '?',
        handler: () => setShowShortcutHelp(true),
        description: 'ショートカット一覧を表示（別キー）',
        preventDefault: false, // ?キーは通常の入力としても使用されるため
      },
      {
        keys: 'ctrl+b',
        handler: () => {
          if (currentStep !== 'home') {
            setIsSidebarCollapsed(!isSidebarCollapsed);
            setIsToolsSidebarCollapsed(!isToolsSidebarCollapsed);
            setIsMobileMenuOpen(false); // モバイルメニューを閉じる
          }
        },
        description: 'サイドバーの折りたたみ/展開',
        enabled: currentStep !== 'home',
      },
      {
        keys: 'ctrl+h',
        handler: () => setCurrentStep('home'),
        description: 'ホームページに戻る',
      },
      {
        keys: 'esc',
        handler: () => {
          // モーダルが開いている場合は閉じる（各モーダルコンポーネントで処理）
          // ここではショートカットヘルプのみ閉じる
          setShowShortcutHelp(false);
        },
        description: 'モーダルを閉じる',
      },
    ],
    {
      enabled: true,
      ignoreInputs: true,
    }
  );

  const renderStep = () => {
    switch (currentStep) {
      case 'home':
        return <HomePage onNavigateToStep={setCurrentStep} />;
      case 'character':
        return newUi ? <CastStation onNavigateToStep={setCurrentStep} /> : <CharacterStep onNavigateToStep={setCurrentStep} />;
      case 'plot1':
        return newUi ? <SeedStation onNavigateToStep={setCurrentStep} /> : <PlotStep1 onNavigateToStep={setCurrentStep} />;
      case 'plot2':
        return newUi ? <PlotStation onNavigateToStep={setCurrentStep} /> : <PlotStep2 onNavigateToStep={setCurrentStep} />;
      case 'synopsis':
        return newUi ? <SynopsisStation onNavigateToStep={setCurrentStep} /> : <SynopsisStep onNavigateToStep={setCurrentStep} />;
      case 'chapter':
        return <ChapterStep onNavigateToStep={setCurrentStep} />;
      case 'draft':
        return <DraftStep onNavigateToStep={setCurrentStep} />;
      case 'review':
        return newUi ? <ReviewStation onNavigateToStep={setCurrentStep} /> : <ReviewStep onNavigateToStep={setCurrentStep} />;
      case 'export':
        return newUi ? <ExportStation onNavigateToStep={setCurrentStep} /> : <ExportStep onNavigateToStep={setCurrentStep} />;
      default:
        return <HomePage onNavigateToStep={setCurrentStep} />;
    }
  };

  return (
    <ErrorBoundary>
      <AIProvider>
        <GenerationProvider>
        <ProjectProvider errorNotifier={errorNotifier}>
        <PendingResultProvider>
          <StepChangeAutoSave currentStep={currentStep} />
          <PreemptiveGenerationManager currentStep={currentStep} />
          <RecapGate />
          <OfflineNotifier />
          <GenerationStatusIndicator />
          <PendingResultModal />

          {/* クラッシュリカバリーダイアログ */}
          <RecoveryDialogWrapper
            showDialog={showRecoveryDialog}
            onClose={() => setShowRecoveryDialog(false)}
          />
          {/* スキップリンク */}
          <a
            href="#main-content"
            className="skip-link"
            aria-label="メインコンテンツにスキップ"
          >
            メインコンテンツにスキップ
          </a>

          <div
            className={`min-h-screen transition-colors duration-300 ${isDarkMode ? 'dark bg-sumi-900' : 'bg-gradient-to-br from-unohana-50 via-unohana-100 to-unohana-200'
              }`}
            role="application"
            aria-label="AI小説創作支援アプリケーション"
          >
            <div className="flex">
              {/* デスクトップでは常時表示、モバイル/タブレットではハンバーガーメニュー経由でスライドイン */}
              <Sidebar
                currentStep={currentStep}
                onStepChange={(step) => {
                  setCurrentStep(step);
                  setIsMobileMenuOpen(false); // ステップ変更時にモバイルメニューを閉じる
                }}
                className={currentStep === 'home' ? 'hidden' : newUi ? 'lg:hidden' : ''}
                isCollapsed={
                  currentStep === 'home'
                    ? true
                    : isDesktop
                      ? isSidebarCollapsed
                      : !isMobileMenuOpen // モバイル/タブレット: メニューが開いている時のみ展開
                }
                onCollapseChange={(collapsed) => {
                  if (isDesktop) {
                    setIsSidebarCollapsed(collapsed);
                  }
                  // モバイルでバックドロップをクリックした時もメニューを閉じる
                  if (collapsed) {
                    setIsMobileMenuOpen(false);
                  }
                }}
              />

              {/* 新UIの資料棚（広い画面のみ） */}
              {newUi && currentStep !== 'home' && (
                <ShelfDock
                  onStepChange={(step) => setCurrentStep(step)}
                  onOpenChange={(open) => {
                    // 資料を開いている間は右パネルを畳んで本文の幅を確保し、閉じたら元に戻す
                    if (open) {
                      toolsCollapsedBeforeShelf.current = isToolsSidebarCollapsed;
                      setIsToolsSidebarCollapsed(true);
                    } else if (toolsCollapsedBeforeShelf.current !== null) {
                      setIsToolsSidebarCollapsed(toolsCollapsedBeforeShelf.current);
                      toolsCollapsedBeforeShelf.current = null;
                    }
                  }}
                />
              )}

              <div className={`flex-1 min-w-0 overflow-hidden transition-all duration-300 ${currentStep === 'home'
                ? 'ml-0'
                : newUi ? 'ml-0' : 'ml-0 lg:ml-64'
                } ${currentStep === 'home' ? 'mr-0' : newUi ? (isToolsSidebarCollapsed ? 'mr-0 lg:mr-12' : 'mr-0 lg:mr-[22rem]') : 'mr-0 lg:mr-64'
                }`}>
                <Header
                  isDarkMode={isDarkMode}
                  onToggleTheme={toggleTheme}
                  onHomeClick={() => setCurrentStep('home')}
                  isSidebarCollapsed={isSidebarCollapsed}
                  isToolsSidebarCollapsed={isToolsSidebarCollapsed}
                  onToggleBothSidebars={() => {
                    const newState = !(isSidebarCollapsed && isToolsSidebarCollapsed);
                    setIsSidebarCollapsed(newState);
                    setIsToolsSidebarCollapsed(newState);
                  }}
                  showSidebarControls={currentStep !== 'home'}
                  currentStep={currentStep}
                  onNavigate={(step, _chapterId) => {
                    setCurrentStep(step);
                    // 章IDが必要な場合は、各ステップコンポーネントで処理
                    // 必要に応じて、ここで章IDを状態として管理することも可能
                  }}
                  onToggleMobileMenu={toggleMobileMenu}
                  onToggleMobileToolsMenu={() => setIsMobileToolsMenuOpen(!isMobileToolsMenuOpen)}
                  onShowOnboarding={handleShowOnboarding}
                />

                {newUi && currentStep !== 'home' && (
                  <RouteNav
                    currentStep={currentStep}
                    onStepChange={(step) => {
                      setCurrentStep(step);
                      setIsMobileMenuOpen(false);
                    }}
                  />
                )}

                <main
                  id="main-content"
                  className="p-6"
                  role="main"
                  aria-label="メインコンテンツ"
                  tabIndex={-1}
                >
                  {renderStep()}
                </main>
              </div>

              {/* PC（デスクトップ）環境ではホーム画面でツールサイドバーを非表示 */}
              {!(isDesktop && currentStep === 'home') && (
                <ToolsSidebar
                  className="hidden lg:block"
                  isCollapsed={isToolsSidebarCollapsed}
                  onCollapseChange={setIsToolsSidebarCollapsed}
                  currentStep={currentStep}
                  listenToolEvents
                  onStepChange={setCurrentStep}
                />
              )}

              {/* モバイル用ツールメニュー（右側ドロワー） */}
              <MobileMenu
                isOpen={isMobileToolsMenuOpen}
                onClose={() => setIsMobileToolsMenuOpen(false)}
                position="right"
                title="支援・ツール"
              >
                <div className="h-full bg-white dark:bg-gray-800 overflow-y-auto">
                  <ToolsSidebar
                    className="w-full shadow-none border-none relative h-auto min-h-full"
                    isCollapsed={false}
                    currentStep={currentStep}
                    onStepChange={(step) => {
                      setCurrentStep(step);
                      setIsMobileToolsMenuOpen(false);
                    }}
                  />
                </div>
              </MobileMenu>
            </div>
          </div>

          {/* ショートカットヘルプモーダル */}
          <ShortcutHelpModal
            isOpen={showShortcutHelp}
            onClose={() => setShowShortcutHelp(false)}
          />

          {/* オンボーディング */}
          <Onboarding
            isOpen={showOnboarding}
            onClose={() => setShowOnboarding(false)}
            onComplete={() => {
              setShowOnboarding(false);
            }}
            mode={onboardingMode}
          />
        </PendingResultProvider>
        </ProjectProvider>
        </GenerationProvider>
      </AIProvider>
    </ErrorBoundary>
  );
}

export default App;