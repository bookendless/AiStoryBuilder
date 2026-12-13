import React, { useState, useCallback } from 'react';
import { Sparkles, Loader, CheckCircle, FileText } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { usePendingResult } from '../../contexts/usePendingResult';
import { useToast } from '../useToast';
import { useErrorHandler } from '../../hooks/useErrorHandler';
import { useAILog } from '../common/hooks/useAILog';
import { aiService } from '../../services/aiService';
import { CHAPTER_PROMPT_CAP } from '../../services/prompts/chapter';
import { buildChapterPlanPrompt } from '../../services/chapter/chapterPlanPrompt';
import { parseChapterList } from '../../services/chapter/parseChapterList';
import { buildCreativePointsInstruction } from '../../services/prompts/creativePoints';
import { splitCreativePoints } from '../../services/creativePoints/parseCreativePoints';
import { buildBranchInstruction } from '../../services/creativePoints/buildBranchInstruction';
import { AILogPanel } from '../common/AILogPanel';
import { AILoadingIndicator } from '../common/AILoadingIndicator';
import { StructureProgress } from '../steps/chapter/types';
import { exportFile } from '../../utils/mobileExportUtils';

export const ChapterAssistantPanel: React.FC = () => {
    const { currentProject, updateProject } = useProject();
    const { settings, isConfigured } = useAI();
    const { showSuccess, showInfo, showError } = useToast();
    const { handleAPIError } = useErrorHandler();
    const { startTask, completeTask, cancelByKey, isKeyActive } = useGeneration();
    const { proposeResult } = usePendingResult();
    const { aiLogs, addLog } = useAILog({
        projectId: currentProject?.id,
        autoLoad: true,
    });

    // 生成タスクの識別キー（種別ごと）。実行中判定はマネージャから導出
    const pid = currentProject?.id ?? 'none';
    const basicKey = `${pid}:chapter:basic`;
    const structureKey = `${pid}:chapter:structure`;
    const isGenerating = isKeyActive(basicKey);
    const isGeneratingStructure = isKeyActive(structureKey);

    // 構成バランスの状態管理
    const [structureProgress, setStructureProgress] = useState<StructureProgress>({
        introduction: false,
        development: false,
        climax: false,
        conclusion: false,
    });

    // プロジェクトが変更されたときに構成バランスの状態を初期化
    React.useEffect(() => {
        if (currentProject) {
            setStructureProgress({
                introduction: currentProject.structureProgress?.introduction || false,
                development: currentProject.structureProgress?.development || false,
                climax: currentProject.structureProgress?.climax || false,
                conclusion: currentProject.structureProgress?.conclusion || false,
            });
        }
    }, [currentProject]);

    // AIプロンプトを構築（作品情報の組み立ては services/chapter/chapterPlanPrompt.ts と共有）
    const buildAIPrompt = useCallback((type: 'basic' | 'structure') => {
        const incomplete: string[] = [];
        if (!structureProgress.introduction) incomplete.push('導入部');
        if (!structureProgress.development) incomplete.push('展開部');
        if (!structureProgress.climax) incomplete.push('クライマックス');
        if (!structureProgress.conclusion) incomplete.push('結末部');
        return buildChapterPlanPrompt(currentProject, type, incomplete.join('、'));
    }, [currentProject, structureProgress]);

    // AI応答を解析（共有パーサを使用。先回り生成（Phase D）と解析ロジックを共通化）
    const parseAIResponse = useCallback((content: string) => parseChapterList(content), []);

    // キャンセルハンドラー（マネージャ経由でkey単位にabort）
    const handleCancelBasic = useCallback(() => {
        cancelByKey(basicKey);
    }, [cancelByKey, basicKey]);

    const handleCancelStructure = useCallback(() => {
        cancelByKey(structureKey);
    }, [cancelByKey, structureKey]);

    // 基本章立て生成
    const handleAIGenerate = async (branchInstruction?: string) => {
        if (!isConfigured) {
            handleAPIError(
                new Error('AI設定が必要です'),
                '章立て生成',
                {
                    title: 'AI設定が必要',
                    duration: 7000,
                }
            );
            return;
        }

        if (!currentProject) return;

        // マネージャに生成タスクを登録（同keyの既存タスクは自動でキャンセル・置換）
        const { id: taskId, signal } = startTask({
            key: basicKey,
            label: '章立てを生成中',
            step: 'chapter',
        });

        // 創造ポイント（Phase C）: 設定ONなら分岐候補の付記を要求する
        const cpEnabled = settings.creativePointsEnabled !== false;

        try {
            let prompt = buildAIPrompt('basic');
            if (branchInstruction) {
                prompt += `\n\n【別案の指定】${branchInstruction}`;
            }
            if (cpEnabled) {
                prompt += buildCreativePointsInstruction('章立て');
            }
            const response = await aiService.generateContent({
                prompt,
                type: 'chapter',
                settings,
                signal,
                maxPromptLength: CHAPTER_PROMPT_CAP,
                projectId: currentProject?.id,
                purpose: 'plan',
            });

            // キャンセルされた場合は処理をスキップ
            if (signal.aborted) {
                return;
            }

            if (response.error) {
                // エラーの場合はログを保存
                addLog({
                    type: 'basic',
                    prompt,
                    response: response.content || '',
                    error: response.error,
                    parsedChapters: []
                });
                handleAPIError(
                    new Error(response.error),
                    '章立て生成',
                    {
                        title: 'AI生成エラー',
                        duration: 10000,
                        showDetails: true,
                        onRetry: () => handleAIGenerate(),
                    }
                );
                return;
            }

            // 創造ポイントのマーカー以降を章立て本文から分離してから解析する
            const { content: chapterContent, creativePoints } = cpEnabled
                ? splitCreativePoints(response.content)
                : { content: response.content, creativePoints: [] };
            const newChapters = parseAIResponse(chapterContent);

            // 解析結果を含めてログを保存
            addLog({
                type: 'basic',
                prompt,
                response: response.content || '',
                error: response.error,
                parsedChapters: newChapters
            });

            if (newChapters.length > 0) {
                const chaptersToAdd = newChapters;

                // 不完全な章があるかチェック
                const incompleteChapters = newChapters.filter((ch: {
                    id: string;
                    title: string;
                    summary: string;
                    characters?: string[];
                    setting?: string;
                    mood?: string;
                    keyEvents?: string[];
                }) =>
                    !ch.summary || !ch.setting || !ch.mood || !ch.keyEvents?.length || !ch.characters?.length
                );

                const previewText = [
                    incompleteChapters.length > 0
                        ? `⚠ ${incompleteChapters.length}章で情報が不完全です。反映後に手動編集できます。\n`
                        : '',
                    ...newChapters.map((ch: { title: string; summary?: string }, i: number) =>
                        `${i + 1}. ${ch.title}\n   ${ch.summary || '(概要なし)'}`
                    ),
                ].filter(Boolean).join('\n\n');

                // 即時反映せず、確認モーダルで反映/破棄を選べるよう保留に登録
                proposeResult({
                    label: `章立て（${newChapters.length}章追加）`,
                    preview: previewText,
                    projectId: currentProject.id,
                    onApply: () => updateProject(project => ({
                            chapters: [...project.chapters, ...chaptersToAdd],
                        }), false, currentProject.id),
                    creativePoints: creativePoints.length > 0 ? creativePoints : undefined,
                    onRegenerateWithSelections:
                        creativePoints.length > 0
                            ? (selections) =>
                                  handleAIGenerate(buildBranchInstruction(selections))
                            : undefined,
                });
            } else {
                handleAPIError(
                    new Error('章立ての解析に失敗しました'),
                    '章立て生成',
                    {
                        title: '解析エラー',
                        duration: 10000,
                        showDetails: true,
                        onRetry: () => handleAIGenerate(),
                    }
                );
            }

        } catch (error) {
            // キャンセルされた場合はエラーを表示しない
            if (error instanceof Error && error.name === 'AbortError') {
                return;
            }
            const errorMessage = error instanceof Error ? error.message : '不明なエラー';
            addLog({
                type: 'basic',
                prompt: buildAIPrompt('basic'),
                response: '',
                error: errorMessage
            });
            handleAPIError(
                error,
                '章立て生成',
                {
                    title: 'AI生成中にエラーが発生しました',
                    duration: 10000,
                    showDetails: true,
                    onRetry: () => handleAIGenerate(),
                }
            );
        } finally {
            // 成否・キャンセルに関わらずタスクを除去（キャンセル済みならno-op）
            completeTask(taskId);
        }
    };

    // 構成バランス分析に基づく章立て生成
    const handleStructureBasedAIGenerate = async (branchInstruction?: string) => {
        if (!isConfigured || !currentProject) {
            handleAPIError(
                new Error('AI設定が完了していません'),
                '構成バランス章立て生成',
                {
                    title: 'AI設定が必要',
                    duration: 7000,
                }
            );
            return;
        }

        // 完了していない構成要素を特定
        const incompleteStructures = [];
        if (!structureProgress.introduction) incompleteStructures.push('導入部');
        if (!structureProgress.development) incompleteStructures.push('展開部');
        if (!structureProgress.climax) incompleteStructures.push('クライマックス');
        if (!structureProgress.conclusion) incompleteStructures.push('結末部');

        if (incompleteStructures.length === 0) {
            showInfo('すべての構成要素が完了しています。新しい章を追加する場合は「AI章立て提案」をご利用ください。');
            return;
        }

        // マネージャに生成タスクを登録（同keyの既存タスクは自動でキャンセル・置換）
        const { id: taskId, signal } = startTask({
            key: structureKey,
            label: '構成ベース章立てを生成中',
            step: 'chapter',
        });

        // 創造ポイント（Phase C）: 設定ONなら分岐候補の付記を要求する
        const cpEnabled = settings.creativePointsEnabled !== false;

        try {
            let prompt = buildAIPrompt('structure');
            if (branchInstruction) {
                prompt += `\n\n【別案の指定】${branchInstruction}`;
            }
            if (cpEnabled) {
                prompt += buildCreativePointsInstruction('章立て');
            }
            const response = await aiService.generateContent({
                prompt: prompt,
                type: 'chapter',
                settings: settings,
                signal,
                maxPromptLength: CHAPTER_PROMPT_CAP,
                projectId: currentProject?.id,
                purpose: 'plan',
            });

            // キャンセルされた場合は処理をスキップ
            if (signal.aborted) {
                return;
            }

            if (response.content && !response.error) {
                // 創造ポイントのマーカー以降を章立て本文から分離してから解析する
                const { content: chapterContent, creativePoints } = cpEnabled
                    ? splitCreativePoints(response.content)
                    : { content: response.content, creativePoints: [] };
                const newChapters = parseAIResponse(chapterContent);

                // 解析結果を含めてログを保存
                addLog({
                    type: 'structure',
                    prompt,
                    response: response.content || '',
                    error: response.error,
                    parsedChapters: newChapters
                });

                if (newChapters.length > 0) {
                    const chaptersToAdd = newChapters;

                    // 不完全な章があるかチェック
                    const incompleteChapters = newChapters.filter((ch: {
                        id: string;
                        title: string;
                        summary: string;
                        characters?: string[];
                        setting?: string;
                        mood?: string;
                        keyEvents?: string[];
                    }) =>
                        !ch.summary || !ch.setting || !ch.mood || !ch.keyEvents?.length || !ch.characters?.length
                    );

                    const previewText = [
                        `対象: ${incompleteStructures.join('、')}`,
                        incompleteChapters.length > 0
                            ? `⚠ ${incompleteChapters.length}章で情報が不完全です。反映後に手動編集できます。`
                            : '',
                        '',
                        ...newChapters.map((ch: { title: string; summary?: string }, i: number) =>
                            `${i + 1}. ${ch.title}\n   ${ch.summary || '(概要なし)'}`
                        ),
                    ].filter(Boolean).join('\n\n');

                    // 即時反映せず、確認モーダルで反映/破棄を選べるよう保留に登録
                    proposeResult({
                        label: `構成バランス章立て（${newChapters.length}章追加）`,
                        preview: previewText,
                        projectId: currentProject.id,
                        onApply: () => updateProject(project => ({
                            chapters: [...project.chapters, ...chaptersToAdd],
                        }), false, currentProject.id),
                        creativePoints: creativePoints.length > 0 ? creativePoints : undefined,
                        onRegenerateWithSelections:
                            creativePoints.length > 0
                                ? (selections) =>
                                      handleStructureBasedAIGenerate(buildBranchInstruction(selections))
                                : undefined,
                    });
                } else {
                    showError('章立ての解析に失敗しました。', 10000, {
                        title: '解析エラー',
                        details: '考えられる原因:\n1. AI出力の形式が期待と異なる\n2. 章の開始パターンが見つからない\n3. 必要な情報が不足している\n\nAIの応答内容を確認するにはAIログセクションを確認してください。',
                    });
                }
            } else {
                handleAPIError(
                    new Error(response.error || '不明なエラー'),
                    '構成バランス章立て生成',
                    {
                        title: 'AI生成エラー',
                        duration: 10000,
                        showDetails: true,
                        onRetry: () => handleStructureBasedAIGenerate(),
                    }
                );
            }
        } catch (error) {
            // キャンセルされた場合はエラーを表示しない
            if (error instanceof Error && error.name === 'AbortError') {
                return;
            }
            const errorMessage = error instanceof Error ? error.message : '不明なエラー';
            addLog({
                type: 'structure',
                prompt: buildAIPrompt('structure'),
                response: '',
                error: errorMessage
            });
            console.error('Structure-based AI generation error:', error);
            handleAPIError(
                error,
                '章立て生成',
                {
                    title: 'AI生成中にエラーが発生しました',
                    duration: 10000,
                    showDetails: true,
                    onRetry: () => handleAIGenerate(),
                }
            );
        } finally {
            // 成否・キャンセルに関わらずタスクを除去（キャンセル済みならno-op）
            completeTask(taskId);
        }
    };

    // 構成バランスの更新
    const handleStructureProgressChange = useCallback((section: keyof StructureProgress) => {
        const newProgress = {
            ...structureProgress,
            [section]: !structureProgress[section],
        };
        setStructureProgress(newProgress);

        // プロジェクトに保存
        if (currentProject) {
            updateProject({
                structureProgress: newProgress,
            });
        }
    }, [structureProgress, currentProject, updateProject]);

    // ログコピー機能
    const handleCopyLog = useCallback((log: typeof aiLogs[0]) => {
        const typeLabels: Record<string, string> = {
            basic: '基本AI章立て提案',
            structure: '構成バランスAI提案',
        };
        const typeLabel = typeLabels[log.type] || log.type;
        const logText = `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】
${log.error}` : ''}

${log.parsedChapters && log.parsedChapters.length > 0 ? `【解析された章数】
${log.parsedChapters.length}章

【解析された章の詳細】
${log.parsedChapters.map((ch, i: number) => `${i + 1}. ${ch.title}: ${ch.summary}`).join('\n')}` : ''}`;

        navigator.clipboard.writeText(logText);
        showSuccess('ログをクリップボードにコピーしました');
    }, [showSuccess]);

    // ログダウンロード機能
    const handleDownloadLogs = useCallback(async () => {
        const typeLabels: Record<string, string> = {
            basic: '基本AI章立て提案',
            structure: '構成バランスAI提案',
        };
        const logsText = aiLogs.map(log => {
            const typeLabel = typeLabels[log.type] || log.type;
            return `【AIログ - ${typeLabel}】
時刻: ${log.timestamp.toLocaleString('ja-JP')}

【プロンプト】
${log.prompt}

【AI応答】
${log.response}

${log.error ? `【エラー】
${log.error}` : ''}

${log.parsedChapters && log.parsedChapters.length > 0 ? `【解析された章数】
${log.parsedChapters.length}章

【解析された章の詳細】
${log.parsedChapters.map((ch, i: number) => `${i + 1}. ${ch.title}: ${ch.summary}`).join('\n')}` : ''}

${'='.repeat(80)}`;
        }).join('\n\n');

        const filename = `chapter_ai_logs_${new Date().toISOString().split('T')[0]}.txt`;
        const result = await exportFile({
            filename,
            content: logsText,
            mimeType: 'text/plain',
            title: '章立てAIログ',
        });

        if (result.success) {
            showSuccess('ログをダウンロードしました');
        } else if (result.method === 'error') {
            handleAPIError(
                new Error(result.error || 'ログのダウンロードに失敗しました'),
                'ログのダウンロード',
                {
                    title: 'ログのダウンロードに失敗しました',
                    duration: 5000,
                }
            );
        }
    }, [aiLogs, showSuccess, handleAPIError]);

    if (!currentProject) return null;

    const isAnyLoading = isGenerating || isGeneratingStructure;

    return (
        <div className="space-y-4">
            {/* 生成中のローディングインジケーター */}
            {isAnyLoading && (
                <AILoadingIndicator
                    message={
                        isGeneratingStructure
                            ? '章立て構成を生成中'
                            : '章立てを生成中'
                    }
                    estimatedTime={60}
                    variant="inline"
                    cancellable={true}
                    onCancel={
                        isGeneratingStructure
                            ? handleCancelStructure
                            : handleCancelBasic
                    }
                />
            )}

            {/* AI章立て提案（メイン） */}
            <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2 flex items-center">
                    <Sparkles className="h-4 w-4 mr-2 text-blue-500" />
                    AI章立て提案
                </h3>
                <p className="text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] mb-3">
                    構成詳細（起承転結・三幕構成・四幕構成）を最重要視し、ジャンルに適した章立てを自動生成します。
                </p>
                <button
                    onClick={() => handleAIGenerate()}
                    disabled={isAnyLoading || !isConfigured}
                    className="w-full px-3 py-2 bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-lg hover:scale-105 transition-all duration-200 font-['Noto_Sans_JP'] disabled:opacity-50 disabled:cursor-not-allowed shadow-md flex items-center justify-center space-x-2 text-sm"
                >
                    {isGenerating ? (
                        <>
                            <Loader className="h-4 w-4 animate-spin" />
                            <span>生成中...</span>
                        </>
                    ) : (
                        <>
                            <Sparkles className="h-4 w-4" />
                            <span>AI章立て提案</span>
                        </>
                    )}
                </button>
            </div>

            {/* 構成バランス */}
            <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2 flex items-center">
                    <CheckCircle className="h-4 w-4 mr-2 text-green-500" />
                    構成バランス
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP'] mb-3">
                    各構成要素が実装できているかチェックしてください
                </p>
                <div className="space-y-2">
                    {(['introduction', 'development', 'climax', 'conclusion'] as const).map((key) => {
                        const labels = {
                            introduction: { name: '導入部', desc: '世界観、キャラクター、基本設定を提示' },
                            development: { name: '展開部', desc: '葛藤や問題を発展させ、物語を深める' },
                            climax: { name: 'クライマックス', desc: '物語の最高潮、最大の転換点' },
                            conclusion: { name: '結末部', desc: '問題の解決、物語の締めくくり' },
                        };
                        const label = labels[key];
                        const completed = structureProgress[key];

                        return (
                            <div key={key} className="p-2 bg-gray-50 dark:bg-gray-700 rounded-lg">
                                <div className="flex items-center space-x-2">
                                    <button
                                        onClick={() => handleStructureProgressChange(key)}
                                        className="flex items-center justify-center w-4 h-4 rounded border-2 transition-colors flex-shrink-0"
                                        style={{
                                            backgroundColor: completed ? '#10b981' : 'transparent',
                                            borderColor: completed ? '#10b981' : '#d1d5db',
                                        }}
                                    >
                                        {completed && (
                                            <CheckCircle className="w-3 h-3 text-white" />
                                        )}
                                    </button>
                                    <div className="flex-1 min-w-0">
                                        <span className="text-xs font-medium text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">{label.name}</span>
                                        <p className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP'] truncate">{label.desc}</p>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* 構成バランスAI提案ボタン */}
                <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                    <p className="text-xs text-gray-600 dark:text-gray-400 mb-2 font-['Noto_Sans_JP']">
                        未完了の構成要素に焦点を当て、構成詳細を最重要視した章立てをAIが提案します。
                    </p>
                    <button
                        onClick={() => handleStructureBasedAIGenerate()}
                        disabled={isAnyLoading || Object.values(structureProgress).every(Boolean)}
                        className="w-full px-3 py-2 bg-gradient-to-r from-indigo-500 to-indigo-600 text-white rounded-lg hover:scale-105 transition-all duration-200 font-['Noto_Sans_JP'] disabled:opacity-50 disabled:cursor-not-allowed shadow-md flex items-center justify-center space-x-2 text-sm"
                    >
                        {isGeneratingStructure ? (
                            <>
                                <Loader className="h-4 w-4 animate-spin" />
                                <span>生成中...</span>
                            </>
                        ) : Object.values(structureProgress).every(Boolean) ? (
                            <>
                                <CheckCircle className="h-4 w-4" />
                                <span>すべて完了済み</span>
                            </>
                        ) : (
                            <>
                                <Sparkles className="h-4 w-4" />
                                <span>構成バランス提案</span>
                            </>
                        )}
                    </button>
                </div>
            </div>

            {/* 進捗状況 */}
            <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                <h3 className="text-xs font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-1">
                    進捗状況
                </h3>
                <div className="flex justify-between text-xs mb-1">
                    <span className="text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">作成済み章数</span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                        {currentProject.chapters.length} / 10
                    </span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-1.5">
                    <div
                        className="bg-gradient-to-r from-blue-500 to-teal-500 h-1.5 rounded-full transition-all duration-500"
                        style={{ width: `${Math.min((currentProject.chapters.length / 10) * 100, 100)}%` }}
                    />
                </div>
            </div>

            {/* AIログ */}
            <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP'] mb-2 flex items-center">
                    <FileText className="h-4 w-4 mr-2 text-ai-500" />
                    AIログ
                </h3>
                <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <AILogPanel
                        logs={aiLogs}
                        onCopyLog={handleCopyLog}
                        onDownloadLogs={handleDownloadLogs}
                        typeLabels={{
                            'basic': '基本提案',
                            'structure': '構成提案',
                        }}
                        renderLogContent={(log) => (
                            <>
                                {log.parsedChapters && log.parsedChapters.length > 0 && (
                                    <div className="mt-2 text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                                        <strong>解析された章 ({log.parsedChapters.length}章):</strong>
                                        <div className="mt-1">
                                            {log.parsedChapters.map((c) => c.title).join(', ')}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                        compact={true}
                    />
                </div>
            </div>
        </div>
    );
};

