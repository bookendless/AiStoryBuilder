import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { Download, FileText, File, Globe, Check, Copy, Search, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import { sanitizeFileName } from '../../utils/securityUtils';
import { WebNovelExportPanel } from '../export/WebNovelExportPanel';
import { AIUsageDisclosurePanel } from '../export/AIUsageDisclosurePanel';
import { EpubExportPanel } from '../export/EpubExportPanel';
import { isTauriEnvironment } from '../../utils/platformUtils';
import { StepNavigation } from '../common/StepNavigation';
import { Step } from '../../contexts/ProjectContext';
import { buildExportHtml, buildExportMarkdown, buildExportTxt } from '../../services/exportDocument';

interface ExportStepProps {
  onNavigateToStep?: (step: Step) => void;
}


export const ExportStep: React.FC<ExportStepProps> = ({ onNavigateToStep }) => {
  const { currentProject } = useProject();
  const { showSuccess, showError } = useToast();
  const [selectedFormat, setSelectedFormat] = useState('txt');
  const [isExporting, setIsExporting] = useState(false);

  // エクスポート内容の選択
  const [exportOptions, setExportOptions] = useState({
    basicInfo: true,
    characters: true,
    plot: true,
    synopsis: true,
    chapters: true,
    imageBoard: true,
    draft: true,
    glossary: true,
    relationships: true,
    timeline: true,
    worldSettings: true,
    foreshadowings: true,
    memo: true,
    htmlIncludeImages: true,
  });

  // プリセット定義
  const exportPresets = {
    full: {
      name: '完全版',
      description: 'すべての項目を含む',
      options: {
        basicInfo: true,
        characters: true,
        plot: true,
        synopsis: true,
        chapters: true,
        imageBoard: true,
        draft: true,
        glossary: true,
        relationships: true,
        timeline: true,
        worldSettings: true,
        foreshadowings: true,
        memo: true,
        htmlIncludeImages: true,
      },
    },
    draftOnly: {
      name: '草案のみ',
      description: '草案のみをエクスポート',
      options: {
        basicInfo: false,
        characters: false,
        plot: false,
        synopsis: false,
        chapters: false,
        imageBoard: false,
        draft: true,
        glossary: false,
        relationships: false,
        timeline: false,
        worldSettings: false,
        foreshadowings: false,
        memo: false,
        htmlIncludeImages: true,
      },
    },
    settingsOnly: {
      name: '設定資料のみ',
      description: '設定資料のみをエクスポート（草案・メモを除く）',
      options: {
        basicInfo: true,
        characters: true,
        plot: true,
        synopsis: true,
        chapters: true,
        imageBoard: true,
        draft: false,
        glossary: true,
        relationships: true,
        timeline: true,
        worldSettings: true,
        foreshadowings: true,
        memo: false,
        htmlIncludeImages: true,
      },
    },
  };

  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);

  // プリセットを適用する関数
  const applyPreset = (presetKey: keyof typeof exportPresets) => {
    const preset = exportPresets[presetKey];
    setExportOptions(preset.options);
    setSelectedPreset(presetKey);
  };

  // ファイル名のカスタマイズ
  const [customFileName, setCustomFileName] = useState('');
  const [addTimestamp, setAddTimestamp] = useState(false);
  const [addVersion, setAddVersion] = useState(false);
  const [versionNumber, setVersionNumber] = useState(1);

  const [lastExportPath, setLastExportPath] = useState<string | null>(null);

  // プレビュー機能の強化
  const PREVIEW_HEIGHT_DEFAULT = 384;
  const PREVIEW_HEIGHT_MIN = 200;
  const PREVIEW_HEIGHT_MAX = 800;
  const PREVIEW_HEIGHT_STEP = 100;
  const [previewHeight, setPreviewHeight] = useState(PREVIEW_HEIGHT_DEFAULT);
  const [previewSearch, setPreviewSearch] = useState('');
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewContentRef = useRef<HTMLPreElement | HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<number | null>(null);

  // セクション名と検索文字列のマッピング
  const sectionSearchMap: Record<string, string | string[]> = {
    title: currentProject?.title || '',
    // '基本情報' はジャンル等が設定済みの場合のみ出力。'概要' にフォールバック
    basicInfo: ['基本情報', '概要'],
    characters: 'キャラクター一覧',
    plot: 'プロット',
    synopsis: 'あらすじ',
    chapters: '章立て',
    imageBoard: 'イメージボード',
    draft: '草案',
    glossary: '用語集',
    relationships: 'キャラクター相関図',
    timeline: 'タイムライン',
    worldSettings: '世界観設定',
    foreshadowings: '伏線トラッカー',
    memo: 'クイックメモ',
  };

  // 正規表現エスケープ関数
  const escapeRegex = (str: string): string => {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  };

  // セクションまでスクロールする関数
  const scrollToSection = (sectionId: string) => {
    setSelectedSection(sectionId);

    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }

    if (!previewRef.current || !previewContentRef.current) return;

    const candidateEntry = sectionSearchMap[sectionId];
    if (!candidateEntry) return;

    const candidates = Array.isArray(candidateEntry) ? candidateEntry : [candidateEntry];

    scrollTimeoutRef.current = window.setTimeout(() => {
      if (!previewContentRef.current || !previewRef.current) return;

      const contentEl = previewContentRef.current;
      const container = previewRef.current;
      let scrolled = false;

      for (const searchText of candidates) {
        if (!searchText || scrolled) break;

        // Range API でテキストノードの実際のピクセル位置を取得
        const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);
        let node: Text | null;
        let found = false;

        while ((node = walker.nextNode() as Text | null) && !found) {
          const nodeText = node.textContent || '';
          const idx = nodeText.indexOf(searchText);
          if (idx !== -1) {
            const range = document.createRange();
            range.setStart(node, idx);
            range.setEnd(node, idx + searchText.length);

            const rangeRect = range.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();

            const scrollTop = container.scrollTop + rangeRect.top - containerRect.top - 20;
            container.scrollTo({ top: Math.max(0, scrollTop), behavior: 'smooth' });
            found = true;
            scrolled = true;
          }
        }

        // フォールバック: previewSearch でテキストノードが分断された場合のみ使用
        if (!found) {
          const fullText = contentEl.textContent || '';
          const matchIdx = fullText.indexOf(searchText);
          if (matchIdx !== -1) {
            const scrollPosition = (matchIdx / fullText.length) * container.scrollHeight;
            container.scrollTo({
              top: Math.max(0, scrollPosition - 20),
              behavior: 'smooth',
            });
            scrolled = true;
          }
        }
      }

      scrollTimeoutRef.current = null;
    }, 100);
  };

  // コンポーネントのアンマウント時にタイマーをクリア
  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, []);

  // 草案の文字数を計算する
  const draftTotalLength = useMemo(() => {
    if (!currentProject) return 0;
    // すべての章の草案文字数を合計
    const chapterDraftLength = currentProject.chapters.reduce((sum, chapter) => {
      return sum + (chapter.draft?.length || 0);
    }, 0);

    // プロジェクト全体の草案文字数を追加（重複を避ける）
    const projectDraft = currentProject.draft?.trim() || '';
    const projectDraftLength = projectDraft.length;

    // プロジェクト全体の草案が章の草案に含まれていない場合のみ追加
    const isProjectDraftInChapters = currentProject.chapters.some(
      chapter => chapter.draft?.includes(projectDraft)
    );

    return chapterDraftLength + (isProjectDraftInChapters ? 0 : projectDraftLength);
  }, [currentProject]);

  const exportFormats = [
    { id: 'txt', name: 'テキスト (.txt)', icon: FileText, description: 'シンプルなテキスト形式' },
    { id: 'md', name: 'マークダウン (.md)', icon: File, description: '構造化されたマークダウン形式' },
    { id: 'html', name: 'HTML (.html)', icon: Globe, description: 'Webブラウザで表示可能なHTML形式' },
  ];

  // ファイル名を生成する関数
  const generateFileName = (): string => {
    let fileName = customFileName || currentProject?.title || 'export';

    if (addVersion) {
      fileName += `_v${versionNumber}`;
    }

    if (addTimestamp) {
      const now = new Date();
      const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, -5);
      fileName += `_${timestamp}`;
    }

    return fileName;
  };

  const handleExport = async () => {
    if (!currentProject) return;

    setIsExporting(true);

    try {
      let content = '';

      if (selectedFormat === 'txt') {
        content = generateTxtContent();
      } else if (selectedFormat === 'md') {
        content = generateMarkdownContent();
      } else if (selectedFormat === 'html') {
        content = generateHtmlContent();
      }

      const rawFileName = generateFileName();
      const fileName = sanitizeFileName(rawFileName);

      // Tauri環境かどうかを確認（Tauri 2対応）
      const isTauri = isTauriEnvironment();

      // Tauri環境（デスクトップまたはAndroid/iOS）
      if (isTauri) {
        try {
          const { save } = await import('@tauri-apps/plugin-dialog');
          const { writeTextFile } = await import('@tauri-apps/plugin-fs');

          const filePath = await save({
            title: 'ファイルを保存',
            defaultPath: lastExportPath ? `${lastExportPath}/${fileName}.${selectedFormat}` : `${fileName}.${selectedFormat}`,
            filters: [
              {
                name: 'Files',
                extensions: [selectedFormat]
              }
            ]
          });

          if (filePath) {
            await writeTextFile(filePath, content);
            setLastExportPath(filePath);

            try {
              await navigator.clipboard.writeText(content);
            } catch (e) {
              console.warn('クリップボードへのコピーに失敗', e);
            }

            showSuccess('ファイルを指定の場所に保存しました');
            setIsExporting(false);
            return;
          }

          if (filePath === null) {
            setIsExporting(false);
            return;
          }
        } catch (pluginError) {
          console.warn('Tauri plugin error, falling back to share/download:', pluginError);
        }
      }

      let exported = false;

      // Share APIを試行
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          const mimeType = selectedFormat === 'html' ? 'text/html' : selectedFormat === 'md' ? 'text/markdown' : 'text/plain';
          const file = new (window.File || File)([content], `${fileName}.${selectedFormat}`, { type: mimeType }) as File;

          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: fileName,
              files: [file]
            });
            showSuccess('共有メニューを開きました');
            exported = true;
          } else {
            await navigator.share({
              title: fileName,
              text: content
            });
            showSuccess('テキストとして共有しました');
            exported = true;
          }
        } catch (shareError: unknown) {
          if (shareError instanceof Error && shareError.name !== 'AbortError') {
            console.warn('Share API failed:', shareError.message);
          }
        }
      }

      // ブラウザダウンロード
      if (!exported) {
        const blob = new Blob([content], {
          type: selectedFormat === 'html' ? 'text/html' : selectedFormat === 'md' ? 'text/markdown' : 'text/plain'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${fileName}.${selectedFormat}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        try {
          await navigator.clipboard.writeText(content);
        } catch (e) {
          console.warn('クリップボードへのコピーに失敗', e);
        }

        showSuccess('ブラウザ経由でダウンロードを開始しました');
      }

    } catch (error) {
      console.error('Export error:', error);
      showError('エクスポートに失敗しました: ' + (error as Error).message, 7000, {
        title: 'エクスポートエラー',
      });
    } finally {
      setIsExporting(false);
    }
  };

  // クリップボードにコピーする関数
  const handleCopyToClipboard = async () => {
    if (!currentProject) return;

    let content = '';
    if (selectedFormat === 'txt') {
      content = generateTxtContent();
    } else if (selectedFormat === 'md') {
      content = generateMarkdownContent();
    } else if (selectedFormat === 'html') {
      content = generateHtmlContent();
    }

    try {
      await navigator.clipboard.writeText(content);
      showSuccess('クリップボードにコピーしました');
    } catch (error) {
      console.error('Copy error:', error);
      showError('クリップボードへのコピーに失敗しました', 5000, {
        title: 'コピーエラー',
      });
    }
  };


  const generateTxtContent = useCallback(() => (currentProject ? buildExportTxt(currentProject, exportOptions) : ''), [currentProject, exportOptions]);

  const generateMarkdownContent = useCallback(() => (currentProject ? buildExportMarkdown(currentProject, exportOptions) : ''), [currentProject, exportOptions]);

  const generateHtmlContent = useCallback(() => (currentProject ? buildExportHtml(currentProject, exportOptions) : ''), [currentProject, exportOptions]);

  const totalContentLength = useMemo(() => {
    if (!currentProject) return 0;
    if (selectedFormat === 'html') return generateHtmlContent().length;
    if (selectedFormat === 'md') return generateMarkdownContent().length;
    return generateTxtContent().length;
  }, [selectedFormat, currentProject, generateHtmlContent, generateMarkdownContent, generateTxtContent]);

  if (!currentProject) {
    return <div>プロジェクトを選択してください</div>;
  }

  return (
    <div className="space-y-8 overflow-y-auto">
      <StepNavigation
        currentStep="export"
        onPrevious={() => onNavigateToStep?.('review')}
        onNext={() => { }}
      />
      <div className="mb-4 lg:mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-r from-orange-400 to-amber-500">
            <Download className="h-5 w-5 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
            エクスポート
          </h1>
        </div>
        <p className="text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
          作成した物語をさまざまな形式でエクスポートできます。
        </p>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 lg:gap-6">
        {/* Export Options */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-4 lg:p-6 lg:w-[340px] lg:flex-shrink-0">
          <div className="mb-4 lg:mb-6">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
              エクスポート形式
            </h3>
          </div>

          <div className="space-y-4">
            {exportFormats.map((format) => {
              const Icon = format.icon;
              return (
                <button
                  key={format.id}
                  onClick={() => setSelectedFormat(format.id)}
                  className={`w-full p-3 lg:p-4 rounded-lg border-2 transition-all text-left ${selectedFormat === format.id
                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20'
                    : 'border-gray-200 dark:border-gray-600 hover:border-orange-300 dark:hover:border-orange-700'
                    }`}
                >
                  <div className="flex items-center space-x-3">
                    <Icon className={`h-6 w-6 ${selectedFormat === format.id
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-gray-600 dark:text-gray-400'
                      }`} />
                    <div className="flex-1">
                      <div className="font-semibold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
                        {format.name}
                      </div>
                      <div className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
                        {format.description}
                      </div>
                    </div>
                    {selectedFormat === format.id && (
                      <Check className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* ファイル名のカスタマイズ */}
          <div className="mt-4 lg:mt-6 pt-4 lg:pt-6 border-t border-gray-200 dark:border-gray-700">
            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 font-['Noto_Sans_JP']">
              ファイル名設定
            </h4>
            <div className="space-y-3">
              <input
                type="text"
                value={customFileName}
                onChange={(e) => setCustomFileName(e.target.value)}
                placeholder={currentProject.title}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-['Noto_Sans_JP']"
              />
              <div className="space-y-2">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addTimestamp}
                    onChange={(e) => setAddTimestamp(e.target.checked)}
                    className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
                    日時を追加
                  </span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addVersion}
                    onChange={(e) => setAddVersion(e.target.checked)}
                    className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
                    バージョン番号を追加
                  </span>
                </label>
                {addVersion && (
                  <input
                    type="number"
                    value={versionNumber}
                    onChange={(e) => setVersionNumber(parseInt(e.target.value) || 1)}
                    min="1"
                    className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-['Noto_Sans_JP']"
                  />
                )}
              </div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-['Noto_Sans_JP']">
                ファイル名: {generateFileName()}.{selectedFormat}
              </div>
            </div>
          </div>

          {/* プリセット選択 */}
          <div className="mt-4 lg:mt-6 pt-4 lg:pt-6 border-t border-gray-200 dark:border-gray-700">
            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 font-['Noto_Sans_JP']">
              プリセット
            </h4>
            <div className="grid grid-cols-1 gap-2 mb-4">
              {Object.entries(exportPresets).map(([key, preset]) => (
                <button
                  key={key}
                  onClick={() => applyPreset(key as keyof typeof exportPresets)}
                  className={`p-3 rounded-lg border-2 transition-all text-left ${selectedPreset === key
                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20'
                    : 'border-gray-200 dark:border-gray-600 hover:border-orange-300 dark:hover:border-orange-700'
                    }`}
                >
                  <div className="font-semibold text-gray-900 dark:text-white text-sm font-['Noto_Sans_JP']">
                    {preset.name}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP'] mt-1">
                    {preset.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* エクスポートする内容の選択 */}
          <div className="mt-4 lg:mt-6 pt-4 lg:pt-6 border-t border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
                エクスポートする内容
              </h4>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setExportOptions({
                      basicInfo: true, characters: true, plot: true, synopsis: true,
                      chapters: true, imageBoard: true, draft: true, glossary: true,
                      relationships: true, timeline: true, worldSettings: true,
                      foreshadowings: true, memo: true, htmlIncludeImages: true,
                    });
                    setSelectedPreset(null);
                  }}
                  className="text-xs px-2 py-1 rounded text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20 font-['Noto_Sans_JP']"
                >
                  すべて選択
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOptions({
                      basicInfo: false, characters: false, plot: false, synopsis: false,
                      chapters: false, imageBoard: false, draft: false, glossary: false,
                      relationships: false, timeline: false, worldSettings: false,
                      foreshadowings: false, memo: false, htmlIncludeImages: false,
                    });
                    setSelectedPreset(null);
                  }}
                  className="text-xs px-2 py-1 rounded text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 font-['Noto_Sans_JP']"
                >
                  すべて解除
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {[
                { key: 'basicInfo', label: '基本情報' },
                { key: 'characters', label: 'キャラクター' },
                { key: 'plot', label: 'プロット' },
                { key: 'synopsis', label: 'あらすじ' },
                { key: 'chapters', label: '章立て' },
                { key: 'imageBoard', label: 'イメージボード' },
                { key: 'draft', label: '草案' },
                { key: 'glossary', label: '用語集' },
                { key: 'relationships', label: '相関図' },
                { key: 'timeline', label: 'タイムライン' },
                { key: 'worldSettings', label: '世界観' },
                { key: 'foreshadowings', label: '伏線トラッカー' },
                { key: 'memo', label: 'クイックメモ' },
              ].map((option) => (
                <label key={option.key} className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exportOptions[option.key as keyof typeof exportOptions]}
                    onChange={(e) => {
                      setExportOptions({
                        ...exportOptions,
                        [option.key]: e.target.checked,
                      });
                      setSelectedPreset(null);
                    }}
                    className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
                    {option.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* HTML形式専用オプション */}
          {selectedFormat === 'html' && (
            <div className="mt-4 pt-4 border-t border-orange-200 dark:border-orange-800">
              <h4 className="text-sm font-semibold text-orange-600 dark:text-orange-400 mb-2 font-['Noto_Sans_JP']">
                HTML専用オプション
              </h4>
              <label className="flex items-center space-x-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportOptions.htmlIncludeImages}
                  onChange={(e) => setExportOptions({ ...exportOptions, htmlIncludeImages: e.target.checked })}
                  className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300 font-['Noto_Sans_JP']">
                  キャラクター画像を含める
                </span>
              </label>
            </div>
          )}

          <div className="mt-4 lg:mt-6 pt-4 lg:pt-6 border-t border-gray-200 dark:border-gray-700 space-y-2">
            <button
              onClick={handleExport}
              disabled={isExporting}
              className="w-full flex items-center justify-center space-x-2 bg-gradient-to-r from-ai-500 to-ai-700 text-white px-6 py-3 rounded-lg hover:scale-105 transition-all duration-200 shadow-lg font-semibold disabled:opacity-50 font-['Noto_Sans_JP']"
            >
              <Download className="h-5 w-5" />
              <span>{isExporting ? 'エクスポート中...' : 'エクスポート開始'}</span>
            </button>
            <button
              onClick={handleCopyToClipboard}
              className="w-full flex items-center justify-center space-x-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 px-6 py-3 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-all duration-200 font-semibold font-['Noto_Sans_JP']"
            >
              <Copy className="h-5 w-5" />
              <span>クリップボードにコピー</span>
            </button>
          </div>
        </div>

        {/* 右カラム: プロジェクト概要 + プレビュー */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
        {/* Project Summary */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-4 lg:p-6">
          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 lg:mb-6 font-['Noto_Sans_JP']">
            プロジェクト概要
          </h3>

          <div className="space-y-4">
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white mb-2 font-['Noto_Sans_JP']">
                {currentProject.title}
              </h4>
              <p className="text-gray-600 dark:text-gray-400 text-sm font-['Noto_Sans_JP']">
                {currentProject.description || '説明なし'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-pink-100 dark:bg-pink-900/30 text-pink-700 dark:text-pink-300 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                キャラ <strong>{currentProject.characters.length}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                章 <strong>{currentProject.chapters.length}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                あらすじ <strong>{currentProject.synopsis.length}</strong>字
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                草案 <strong>{draftTotalLength}</strong>字
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                作成 {(currentProject.createdAt instanceof Date ? currentProject.createdAt : new Date(currentProject.createdAt)).toLocaleDateString('ja-JP')}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 rounded-full text-xs font-medium font-['Noto_Sans_JP']">
                更新 {(currentProject.updatedAt instanceof Date ? currentProject.updatedAt : new Date(currentProject.updatedAt)).toLocaleDateString('ja-JP')}
              </span>
            </div>
          </div>
        </div>
        {/* エクスポートプレビュー */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-4 lg:p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
            エクスポートプレビュー
          </h3>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setPreviewHeight(Math.max(PREVIEW_HEIGHT_MIN, previewHeight - PREVIEW_HEIGHT_STEP))}
              className="p-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
              title="高さを減らす"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              onClick={() => setPreviewHeight(Math.min(PREVIEW_HEIGHT_MAX, previewHeight + PREVIEW_HEIGHT_STEP))}
              className="p-1 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
              title="高さを増やす"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 検索機能 */}
        <div className="mb-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={previewSearch}
              onChange={(e) => setPreviewSearch(e.target.value)}
              placeholder="プレビュー内を検索..."
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-['Noto_Sans_JP']"
            />
            {previewSearch && (
              <button
                onClick={() => setPreviewSearch('')}
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* セクション別ジャンプ */}
        <div className="mb-4 flex flex-wrap gap-2">
          {[
            { id: 'title', label: 'タイトル' },
            { id: 'basicInfo', label: '基本情報' },
            { id: 'characters', label: 'キャラクター' },
            { id: 'plot', label: 'プロット' },
            { id: 'synopsis', label: 'あらすじ' },
            { id: 'chapters', label: '章立て' },
            { id: 'draft', label: '草案' },
            { id: 'glossary', label: '用語集' },
            { id: 'relationships', label: '相関図' },
            { id: 'timeline', label: 'タイムライン' },
            { id: 'worldSettings', label: '世界観' },
            { id: 'foreshadowings', label: '伏線トラッカー' },
            { id: 'memo', label: 'クイックメモ' },
          ]
            .filter((section) => exportOptions[section.id as keyof typeof exportOptions] || section.id === 'title')
            .map((section) => (
              <button
                key={section.id}
                onClick={() => scrollToSection(section.id)}
                className={`px-3 py-1 text-xs rounded-lg transition-colors font-['Noto_Sans_JP'] ${selectedSection === section.id
                  ? 'bg-orange-500 text-white'
                  : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
                  }`}
              >
                {section.label}
              </button>
            ))}
        </div>

        <div
          ref={previewRef}
          className="bg-gray-50 dark:bg-gray-700 p-4 rounded-lg overflow-y-auto"
          style={{ maxHeight: `${previewHeight}px` }}
        >
          {selectedFormat === 'html' ? (
            <div className="text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
              <p className="mb-2">HTML形式では、美しくスタイリングされた文書が生成されます。</p>
              <p className="mb-2">以下の内容が含まれます：</p>
              <ul className="list-disc list-inside space-y-1 ml-4">
                {exportOptions.basicInfo && <li>プロジェクトタイトルと概要</li>}
                {exportOptions.characters && <li>キャラクター一覧（外見・性格・背景情報付き）</li>}
                {exportOptions.plot && <li>プロット情報（テーマ・舞台・フック・構成詳細）</li>}
                {exportOptions.synopsis && <li>あらすじ</li>}
                {exportOptions.chapters && <li>章立て</li>}
                {exportOptions.imageBoard && <li>イメージボード</li>}
                {exportOptions.draft && <li>草案内容</li>}
                {exportOptions.glossary && <li>用語集</li>}
                {exportOptions.relationships && <li>キャラクター相関図</li>}
                {exportOptions.timeline && <li>タイムライン</li>}
                {exportOptions.worldSettings && <li>世界観設定</li>}
                {exportOptions.foreshadowings && <li>伏線トラッカー（サマリー付き）</li>}
                {exportOptions.memo && <li>クイックメモ</li>}
                <li>作成日・更新日のメタデータ</li>
              </ul>
              <p className="mt-4 text-xs text-gray-500">
                ※ HTMLファイルはWebブラウザで開くと、読みやすい形式で表示されます。
              </p>
            </div>
          ) : (
            <pre
              ref={previewContentRef as React.RefObject<HTMLPreElement>}
              className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap font-['Noto_Sans_JP']"
            >
              {(() => {
                const content = selectedFormat === 'md' ? generateMarkdownContent() : generateTxtContent();
                if (previewSearch) {
                  try {
                    const escapedSearch = escapeRegex(previewSearch);
                    const searchRegex = new RegExp(escapedSearch, 'gi');
                    const parts = content.split(searchRegex);
                    const matches = content.match(searchRegex);
                    if (matches) {
                      return parts.map((part: string, i: number) => (
                        <React.Fragment key={i}>
                          {part}
                          {i < parts.length - 1 && matches && matches[i] && (
                            <mark className="bg-yellow-300 dark:bg-yellow-600">{matches[i]}</mark>
                          )}
                        </React.Fragment>
                      ));
                    }
                  } catch (error) {
                    console.warn('検索正規表現エラー:', error);
                    // エラー時は通常の文字列検索にフォールバック
                    const index = content.toLowerCase().indexOf(previewSearch.toLowerCase());
                    if (index !== -1) {
                      return (
                        <>
                          {content.substring(0, index)}
                          <mark className="bg-yellow-300 dark:bg-yellow-600">
                            {content.substring(index, index + previewSearch.length)}
                          </mark>
                          {content.substring(index + previewSearch.length)}
                        </>
                      );
                    }
                  }
                }
                return content;
              })()}
            </pre>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-sm text-gray-600 dark:text-gray-400 font-['Noto_Sans_JP']">
          <div>
            総文字数: {totalContentLength.toLocaleString()} 文字
          </div>
          <button
            onClick={handleCopyToClipboard}
            className="flex items-center space-x-1 text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300"
          >
            <Copy className="h-4 w-4" />
            <span>コピー</span>
          </button>
        </div>

        {/* 投稿サイト向け出力 */}
        <WebNovelExportPanel />

        {/* AI利用状況（投稿時の区分申告用） */}
        <AIUsageDisclosurePanel />

        {/* EPUB出力 */}
        <EpubExportPanel />
      </div>
        </div>
      </div>
    </div>
  );
};