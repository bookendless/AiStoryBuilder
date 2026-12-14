/**
 * 書き出しの文書づくり（テキスト・マークダウン・HTML）。
 * もとは ExportStep の中にあったものを、新UIの書き出しの駅からも使えるように外へ出した。中身は同じ。
 */
import type { Project } from '../types/project/project';
import { escapeHtml } from '../utils/securityUtils';
import { rubyNotationToHtml } from '../utils/rubyUtils';

/** 書き出しに入れる項目 */
export interface ExportContentOptions {
  basicInfo: boolean;
  characters: boolean;
  plot: boolean;
  synopsis: boolean;
  chapters: boolean;
  imageBoard: boolean;
  draft: boolean;
  glossary: boolean;
  relationships: boolean;
  timeline: boolean;
  worldSettings: boolean;
  foreshadowings: boolean;
  memo: boolean;
  htmlIncludeImages: boolean;
}

// プロット構成形式の表示ラベル
export const STRUCTURE_LABELS: Record<string, string> = {
  'kishotenketsu': '起承転結',
  'three-act': '三幕構成',
  'four-act': '四幕構成',
  'heroes-journey': 'ヒーローズ・ジャーニー',
  'beat-sheet': 'ビートシート',
  'mystery-suspense': 'ミステリー・サスペンス',
};

export function buildExportTxt(currentProject: Project, exportOptions: ExportContentOptions): string {

  let content = `${currentProject.title}\n`;
  content += '='.repeat(currentProject.title.length) + '\n\n';

  if (exportOptions.basicInfo) {
    if (currentProject.description) {
      content += `概要: ${currentProject.description}\n\n`;
    }

    // ジャンル・読者層・テーマ情報の追加
    if (currentProject.mainGenre || currentProject.subGenre || currentProject.targetReader || currentProject.projectTheme) {
      content += '基本情報\n';
      content += '-'.repeat(20) + '\n';
      if (currentProject.mainGenre) content += `メインジャンル: ${currentProject.mainGenre}\n`;
      if (currentProject.subGenre) content += `サブジャンル: ${currentProject.subGenre}\n`;
      if (currentProject.targetReader) content += `読者層: ${currentProject.targetReader}\n`;
      if (currentProject.projectTheme) content += `プロジェクトテーマ: ${currentProject.projectTheme}\n`;
      content += '\n';
    }
  }

  if (exportOptions.characters && currentProject.characters.length > 0) {
    content += 'キャラクター一覧\n';
    content += '-'.repeat(20) + '\n';
    currentProject.characters.forEach(char => {
      content += `${char.name} (${char.role})\n`;
      if (char.appearance) content += `外見: ${char.appearance}\n`;
      if (char.personality) content += `性格: ${char.personality}\n`;
      if (char.background) content += `背景: ${char.background}\n`;
      if (char.speechStyle) content += `口調: ${char.speechStyle}\n`;
      content += '\n';
    });
  }

  if (exportOptions.plot && (currentProject.plot.theme || currentProject.plot.setting || currentProject.plot.hook || currentProject.plot.protagonistGoal || currentProject.plot.mainObstacle || currentProject.plot.ending)) {
    content += 'プロット\n';
    content += '-'.repeat(20) + '\n';
    if (currentProject.plot.theme) content += `テーマ: ${currentProject.plot.theme}\n\n`;
    if (currentProject.plot.setting) content += `舞台: ${currentProject.plot.setting}\n\n`;
    if (currentProject.plot.hook) content += `フック: ${currentProject.plot.hook}\n\n`;
    if (currentProject.plot.protagonistGoal) content += `主人公の目標: ${currentProject.plot.protagonistGoal}\n\n`;
    if (currentProject.plot.mainObstacle) content += `主要な障害: ${currentProject.plot.mainObstacle}\n\n`;
    if (currentProject.plot.ending) content += `物語の結末: ${currentProject.plot.ending}\n\n`;

    // 構成詳細の追加
    if (currentProject.plot.structure) {
      const structureLabel = STRUCTURE_LABELS[currentProject.plot.structure] || currentProject.plot.structure;
      content += `プロット構成形式: ${structureLabel}\n\n`;
    }
    if (currentProject.plot.structure === 'kishotenketsu') {
      if (currentProject.plot.ki) content += `起（導入）: ${currentProject.plot.ki}\n\n`;
      if (currentProject.plot.sho) content += `承（展開）: ${currentProject.plot.sho}\n\n`;
      if (currentProject.plot.ten) content += `転（転換）: ${currentProject.plot.ten}\n\n`;
      if (currentProject.plot.ketsu) content += `結（結末）: ${currentProject.plot.ketsu}\n\n`;
    } else if (currentProject.plot.structure === 'three-act') {
      if (currentProject.plot.act1) content += `第1幕（導入）: ${currentProject.plot.act1}\n\n`;
      if (currentProject.plot.act2) content += `第2幕（展開）: ${currentProject.plot.act2}\n\n`;
      if (currentProject.plot.act3) content += `第3幕（結末）: ${currentProject.plot.act3}\n\n`;
    } else if (currentProject.plot.structure === 'four-act') {
      if (currentProject.plot.fourAct1) content += `第1幕（秩序）: ${currentProject.plot.fourAct1}\n\n`;
      if (currentProject.plot.fourAct2) content += `第2幕（混沌）: ${currentProject.plot.fourAct2}\n\n`;
      if (currentProject.plot.fourAct3) content += `第3幕（秩序）: ${currentProject.plot.fourAct3}\n\n`;
      if (currentProject.plot.fourAct4) content += `第4幕（混沌）: ${currentProject.plot.fourAct4}\n\n`;
    } else if (currentProject.plot.structure === 'heroes-journey') {
      if (currentProject.plot.hj1) content += `日常の世界: ${currentProject.plot.hj1}\n\n`;
      if (currentProject.plot.hj2) content += `冒険への誘い: ${currentProject.plot.hj2}\n\n`;
      if (currentProject.plot.hj3) content += `境界越え: ${currentProject.plot.hj3}\n\n`;
      if (currentProject.plot.hj4) content += `試練と仲間: ${currentProject.plot.hj4}\n\n`;
      if (currentProject.plot.hj5) content += `最大の試練: ${currentProject.plot.hj5}\n\n`;
      if (currentProject.plot.hj6) content += `報酬: ${currentProject.plot.hj6}\n\n`;
      if (currentProject.plot.hj7) content += `帰路: ${currentProject.plot.hj7}\n\n`;
      if (currentProject.plot.hj8) content += `復活と帰還: ${currentProject.plot.hj8}\n\n`;
    } else if (currentProject.plot.structure === 'beat-sheet') {
      if (currentProject.plot.bs1) content += `導入 (Setup): ${currentProject.plot.bs1}\n\n`;
      if (currentProject.plot.bs2) content += `決断 (Break into Two): ${currentProject.plot.bs2}\n\n`;
      if (currentProject.plot.bs3) content += `試練 (Fun and Games): ${currentProject.plot.bs3}\n\n`;
      if (currentProject.plot.bs4) content += `転換点 (Midpoint): ${currentProject.plot.bs4}\n\n`;
      if (currentProject.plot.bs5) content += `危機 (All Is Lost): ${currentProject.plot.bs5}\n\n`;
      if (currentProject.plot.bs6) content += `クライマックス (Finale): ${currentProject.plot.bs6}\n\n`;
      if (currentProject.plot.bs7) content += `結末 (Final Image): ${currentProject.plot.bs7}\n\n`;
    } else if (currentProject.plot.structure === 'mystery-suspense') {
      if (currentProject.plot.ms1) content += `発端（事件発生）: ${currentProject.plot.ms1}\n\n`;
      if (currentProject.plot.ms2) content += `捜査（初期）: ${currentProject.plot.ms2}\n\n`;
      if (currentProject.plot.ms3) content += `仮説とミスリード: ${currentProject.plot.ms3}\n\n`;
      if (currentProject.plot.ms4) content += `第二の事件/急展開: ${currentProject.plot.ms4}\n\n`;
      if (currentProject.plot.ms5) content += `手がかりの統合: ${currentProject.plot.ms5}\n\n`;
      if (currentProject.plot.ms6) content += `解決（真相解明）: ${currentProject.plot.ms6}\n\n`;
      if (currentProject.plot.ms7) content += `エピローグ: ${currentProject.plot.ms7}\n\n`;
    }
  }

  if (exportOptions.synopsis && currentProject.synopsis) {
    content += 'あらすじ\n';
    content += '-'.repeat(20) + '\n';
    content += `${currentProject.synopsis}\n\n`;
  }

  if (exportOptions.chapters && currentProject.chapters.length > 0) {
    content += '章立て\n';
    content += '-'.repeat(20) + '\n';
    currentProject.chapters.forEach((chapter, index) => {
      content += `第${index + 1}章: ${chapter.title}\n`;
      if (chapter.summary) content += `あらすじ: ${chapter.summary}\n`;
      if (chapter.setting) content += `設定・場所: ${chapter.setting}\n`;
      if (chapter.mood) content += `雰囲気・ムード: ${chapter.mood}\n`;
      if (chapter.keyEvents && chapter.keyEvents.length > 0) {
        content += `重要な出来事:\n`;
        chapter.keyEvents.forEach(event => {
          content += `  - ${event}\n`;
        });
      }
      content += '\n';
    });
  }

  if (exportOptions.imageBoard && currentProject.imageBoard.length > 0) {
    content += 'イメージボード\n';
    content += '-'.repeat(20) + '\n';
    currentProject.imageBoard.forEach((image, index) => {
      content += `${index + 1}. ${image.title} (${image.category})\n`;
      if (image.description) content += `   ${image.description}\n`;
      content += `   URL: ${image.url}\n\n`;
    });
  }

  if (exportOptions.draft) {
    // すべての章の草案を結合
    const allDrafts = currentProject.chapters
      .map((chapter, index) => {
        const chapterDraft = chapter.draft || '';
        if (chapterDraft.trim()) {
          return `【第${index + 1}章: ${chapter.title}】\n${chapterDraft}`;
        }
        return null;
      })
      .filter((draft): draft is string => draft !== null);

    // プロジェクト全体の草案がある場合は追加
    const projectDraft = currentProject.draft?.trim() || '';

    if (allDrafts.length > 0 || projectDraft) {
      content += '草案\n';
      content += '-'.repeat(20) + '\n';

      // 章の草案を追加
      if (allDrafts.length > 0) {
        content += allDrafts.join('\n\n') + '\n\n';
      }

      // プロジェクト全体の草案がある場合は追加
      if (projectDraft && !allDrafts.some(d => d.includes(projectDraft))) {
        content += `${projectDraft}\n\n`;
      }
    }
  }

  if (exportOptions.glossary && currentProject.glossary && currentProject.glossary.length > 0) {
    content += '用語集\n';
    content += '-'.repeat(20) + '\n';
    currentProject.glossary.forEach(term => {
      content += `${term.term}`;
      if (term.reading) content += ` (${term.reading})`;
      content += ` [${term.category}]\n`;
      content += `定義: ${term.definition}\n`;
      if (term.notes) content += `備考: ${term.notes}\n`;
      content += '\n';
    });
  }

  if (exportOptions.relationships && currentProject.relationships && currentProject.relationships.length > 0) {
    content += 'キャラクター相関図\n';
    content += '-'.repeat(20) + '\n';
    currentProject.relationships.forEach(rel => {
      const fromChar = currentProject.characters.find(c => c.id === rel.from);
      const toChar = currentProject.characters.find(c => c.id === rel.to);
      const fromName = fromChar?.name || rel.from;
      const toName = toChar?.name || rel.to;
      content += `${fromName} → ${toName} [${rel.type}] (強度: ${rel.strength}/10)\n`;
      if (rel.description) content += `説明: ${rel.description}\n`;
      if (rel.notes) content += `備考: ${rel.notes}\n`;
      content += '\n';
    });
  }

  if (exportOptions.timeline && currentProject.timeline && currentProject.timeline.length > 0) {
    content += 'タイムライン\n';
    content += '-'.repeat(20) + '\n';
    const sortedTimeline = [...currentProject.timeline].sort((a, b) => a.order - b.order);
    sortedTimeline.forEach(event => {
      content += `${event.order}. ${event.title} [${event.category}]\n`;
      if (event.date) content += `日付: ${event.date}\n`;
      content += `説明: ${event.description}\n`;
      if (event.characterIds && event.characterIds.length > 0) {
        const charNames = event.characterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .join(', ');
        content += `関連キャラクター: ${charNames}\n`;
      }
      if (event.chapterId) {
        const chapter = currentProject.chapters.find(c => c.id === event.chapterId);
        if (chapter) content += `関連章: ${chapter.title}\n`;
      }
      content += '\n';
    });
  }

  if (exportOptions.worldSettings && currentProject.worldSettings && currentProject.worldSettings.length > 0) {
    content += '世界観設定\n';
    content += '-'.repeat(20) + '\n';
    currentProject.worldSettings.forEach(setting => {
      content += `${setting.title} [${setting.category}]\n`;
      content += `${setting.content}\n`;
      if (setting.tags && setting.tags.length > 0) {
        content += `タグ: ${setting.tags.join(', ')}\n`;
      }
      content += '\n';
    });
  }

  if (exportOptions.foreshadowings && currentProject.foreshadowings && currentProject.foreshadowings.length > 0) {
    const statusLabels: Record<string, string> = { planted: '設置済み', hinted: '進行中', resolved: '回収済み', abandoned: '破棄' };
    const categoryLabels: Record<string, string> = { character: 'キャラクター', plot: 'プロット', world: '世界観', mystery: 'ミステリー', relationship: '人間関係', other: 'その他' };
    const importanceLabels: Record<string, string> = { high: '★★★高', medium: '★★☆中', low: '★☆☆低' };
    const pointTypeLabels: Record<string, string> = { plant: '📍設置', hint: '💡ヒント', payoff: '🎯回収' };

    content += '伏線トラッカー\n';
    content += '-'.repeat(20) + '\n';
    currentProject.foreshadowings.forEach(foreshadowing => {
      content += `${foreshadowing.title} [${categoryLabels[foreshadowing.category] || foreshadowing.category}]\n`;
      content += `ステータス: ${statusLabels[foreshadowing.status] || foreshadowing.status}\n`;
      content += `重要度: ${importanceLabels[foreshadowing.importance] || foreshadowing.importance}\n`;
      content += `説明: ${foreshadowing.description}\n`;

      if (foreshadowing.points && foreshadowing.points.length > 0) {
        content += 'ポイント:\n';
        foreshadowing.points.forEach(point => {
          const chapter = currentProject.chapters.find(c => c.id === point.chapterId);
          const chapterTitle = chapter?.title || '不明な章';
          content += `  - ${pointTypeLabels[point.type] || point.type}: ${point.description} (${chapterTitle})\n`;
          if (point.lineReference) content += `    引用: 「${point.lineReference}」\n`;
        });
      }

      if (foreshadowing.relatedCharacterIds && foreshadowing.relatedCharacterIds.length > 0) {
        const charNames = foreshadowing.relatedCharacterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .join(', ');
        content += `関連キャラクター: ${charNames}\n`;
      }

      if (foreshadowing.plannedPayoffChapterId) {
        const chapter = currentProject.chapters.find(c => c.id === foreshadowing.plannedPayoffChapterId);
        if (chapter) content += `回収予定章: ${chapter.title}\n`;
        if (foreshadowing.plannedPayoffDescription) content += `回収予定方法: ${foreshadowing.plannedPayoffDescription}\n`;
      }

      if (foreshadowing.tags && foreshadowing.tags.length > 0) {
        content += `タグ: ${foreshadowing.tags.join(', ')}\n`;
      }
      if (foreshadowing.notes) content += `メモ: ${foreshadowing.notes}\n`;
      content += '\n';
    });

    // 伏線サマリー
    const unresolvedCount = currentProject.foreshadowings.filter(f => f.status === 'planted' || f.status === 'hinted').length;
    const resolvedCount = currentProject.foreshadowings.filter(f => f.status === 'resolved').length;
    content += `【伏線サマリー】全${currentProject.foreshadowings.length}件 / 回収済み${resolvedCount}件 / 未回収${unresolvedCount}件\n\n`;
  }

  if (exportOptions.memo) {
    const memoStorageKey = currentProject ? `toolsSidebarMemo:${currentProject.id}` : 'toolsSidebarMemo:global';
    try {
      const savedMemo = localStorage.getItem(memoStorageKey);
      if (savedMemo) {
        const memoData = JSON.parse(savedMemo) as Record<string, string>;
        const memoLabels: Record<string, string> = {
          ideas: 'アイデア',
          tasks: 'タスク',
          notes: 'メモ',
        };
        const hasMemo = Object.values(memoData).some(v => v && v.trim().length > 0);
        if (hasMemo) {
          content += 'クイックメモ\n';
          content += '-'.repeat(20) + '\n';
          Object.entries(memoData).forEach(([key, value]) => {
            if (value && value.trim().length > 0) {
              content += `${memoLabels[key] || key}:\n${value}\n\n`;
            }
          });
        }
      }
    } catch (error) {
      console.error('メモ読み込みエラー:', error);
    }
  }

  return content;
}

export function buildExportMarkdown(currentProject: Project, exportOptions: ExportContentOptions): string {

  let content = `# ${currentProject.title}\n\n`;

  if (exportOptions.basicInfo) {
    if (currentProject.description) {
      content += `## 概要\n\n${currentProject.description}\n\n`;
    }

    // ジャンル・読者層・テーマ情報の追加
    if (currentProject.mainGenre || currentProject.subGenre || currentProject.targetReader || currentProject.projectTheme) {
      content += '## 基本情報\n\n';
      if (currentProject.mainGenre) content += `**メインジャンル**: ${currentProject.mainGenre}\n\n`;
      if (currentProject.subGenre) content += `**サブジャンル**: ${currentProject.subGenre}\n\n`;
      if (currentProject.targetReader) content += `**読者層**: ${currentProject.targetReader}\n\n`;
      if (currentProject.projectTheme) content += `**プロジェクトテーマ**: ${currentProject.projectTheme}\n\n`;
    }
  }

  if (exportOptions.characters && currentProject.characters.length > 0) {
    content += '## キャラクター一覧\n\n';
    currentProject.characters.forEach(char => {
      content += `### ${char.name} (${char.role})\n\n`;
      if (char.appearance) content += `**外見**: ${char.appearance}\n\n`;
      if (char.personality) content += `**性格**: ${char.personality}\n\n`;
      if (char.background) content += `**背景**: ${char.background}\n\n`;
      if (char.speechStyle) content += `**口調**: ${char.speechStyle}\n\n`;
    });
  }

  if (exportOptions.plot && (currentProject.plot.theme || currentProject.plot.setting || currentProject.plot.hook || currentProject.plot.protagonistGoal || currentProject.plot.mainObstacle || currentProject.plot.ending)) {
    content += '## プロット\n\n';
    if (currentProject.plot.theme) content += `**テーマ**: ${currentProject.plot.theme}\n\n`;
    if (currentProject.plot.setting) content += `**舞台**: ${currentProject.plot.setting}\n\n`;
    if (currentProject.plot.hook) content += `**フック**: ${currentProject.plot.hook}\n\n`;
    if (currentProject.plot.protagonistGoal) content += `**主人公の目標**: ${currentProject.plot.protagonistGoal}\n\n`;
    if (currentProject.plot.mainObstacle) content += `**主要な障害**: ${currentProject.plot.mainObstacle}\n\n`;
    if (currentProject.plot.ending) content += `**物語の結末**: ${currentProject.plot.ending}\n\n`;

    // 構成詳細の追加
    if (currentProject.plot.structure) {
      const structureLabel = STRUCTURE_LABELS[currentProject.plot.structure] || currentProject.plot.structure;
      content += `**プロット構成形式**: ${structureLabel}\n\n`;
    }
    if (currentProject.plot.structure === 'kishotenketsu') {
      if (currentProject.plot.ki) content += `**起（導入）**: ${currentProject.plot.ki}\n\n`;
      if (currentProject.plot.sho) content += `**承（展開）**: ${currentProject.plot.sho}\n\n`;
      if (currentProject.plot.ten) content += `**転（転換）**: ${currentProject.plot.ten}\n\n`;
      if (currentProject.plot.ketsu) content += `**結（結末）**: ${currentProject.plot.ketsu}\n\n`;
    } else if (currentProject.plot.structure === 'three-act') {
      if (currentProject.plot.act1) content += `**第1幕（導入）**: ${currentProject.plot.act1}\n\n`;
      if (currentProject.plot.act2) content += `**第2幕（展開）**: ${currentProject.plot.act2}\n\n`;
      if (currentProject.plot.act3) content += `**第3幕（結末）**: ${currentProject.plot.act3}\n\n`;
    } else if (currentProject.plot.structure === 'four-act') {
      if (currentProject.plot.fourAct1) content += `**第1幕（秩序）**: ${currentProject.plot.fourAct1}\n\n`;
      if (currentProject.plot.fourAct2) content += `**第2幕（混沌）**: ${currentProject.plot.fourAct2}\n\n`;
      if (currentProject.plot.fourAct3) content += `**第3幕（秩序）**: ${currentProject.plot.fourAct3}\n\n`;
      if (currentProject.plot.fourAct4) content += `**第4幕（混沌）**: ${currentProject.plot.fourAct4}\n\n`;
    } else if (currentProject.plot.structure === 'heroes-journey') {
      if (currentProject.plot.hj1) content += `**日常の世界**: ${currentProject.plot.hj1}\n\n`;
      if (currentProject.plot.hj2) content += `**冒険への誘い**: ${currentProject.plot.hj2}\n\n`;
      if (currentProject.plot.hj3) content += `**境界越え**: ${currentProject.plot.hj3}\n\n`;
      if (currentProject.plot.hj4) content += `**試練と仲間**: ${currentProject.plot.hj4}\n\n`;
      if (currentProject.plot.hj5) content += `**最大の試練**: ${currentProject.plot.hj5}\n\n`;
      if (currentProject.plot.hj6) content += `**報酬**: ${currentProject.plot.hj6}\n\n`;
      if (currentProject.plot.hj7) content += `**帰路**: ${currentProject.plot.hj7}\n\n`;
      if (currentProject.plot.hj8) content += `**復活と帰還**: ${currentProject.plot.hj8}\n\n`;
    } else if (currentProject.plot.structure === 'beat-sheet') {
      if (currentProject.plot.bs1) content += `**導入 (Setup)**: ${currentProject.plot.bs1}\n\n`;
      if (currentProject.plot.bs2) content += `**決断 (Break into Two)**: ${currentProject.plot.bs2}\n\n`;
      if (currentProject.plot.bs3) content += `**試練 (Fun and Games)**: ${currentProject.plot.bs3}\n\n`;
      if (currentProject.plot.bs4) content += `**転換点 (Midpoint)**: ${currentProject.plot.bs4}\n\n`;
      if (currentProject.plot.bs5) content += `**危機 (All Is Lost)**: ${currentProject.plot.bs5}\n\n`;
      if (currentProject.plot.bs6) content += `**クライマックス (Finale)**: ${currentProject.plot.bs6}\n\n`;
      if (currentProject.plot.bs7) content += `**結末 (Final Image)**: ${currentProject.plot.bs7}\n\n`;
    } else if (currentProject.plot.structure === 'mystery-suspense') {
      if (currentProject.plot.ms1) content += `**発端（事件発生）**: ${currentProject.plot.ms1}\n\n`;
      if (currentProject.plot.ms2) content += `**捜査（初期）**: ${currentProject.plot.ms2}\n\n`;
      if (currentProject.plot.ms3) content += `**仮説とミスリード**: ${currentProject.plot.ms3}\n\n`;
      if (currentProject.plot.ms4) content += `**第二の事件/急展開**: ${currentProject.plot.ms4}\n\n`;
      if (currentProject.plot.ms5) content += `**手がかりの統合**: ${currentProject.plot.ms5}\n\n`;
      if (currentProject.plot.ms6) content += `**解決（真相解明）**: ${currentProject.plot.ms6}\n\n`;
      if (currentProject.plot.ms7) content += `**エピローグ**: ${currentProject.plot.ms7}\n\n`;
    }
  }

  if (exportOptions.synopsis && currentProject.synopsis) {
    content += '## あらすじ\n\n';
    content += `${currentProject.synopsis}\n\n`;
  }

  if (exportOptions.chapters && currentProject.chapters.length > 0) {
    content += '## 章立て\n\n';
    currentProject.chapters.forEach((chapter, index) => {
      content += `### 第${index + 1}章: ${chapter.title}\n\n`;
      if (chapter.summary) content += `**あらすじ:** ${chapter.summary}\n\n`;
      if (chapter.setting) content += `**設定・場所:** ${chapter.setting}\n\n`;
      if (chapter.mood) content += `**雰囲気・ムード:** ${chapter.mood}\n\n`;
      if (chapter.keyEvents && chapter.keyEvents.length > 0) {
        content += `**重要な出来事:**\n\n`;
        chapter.keyEvents.forEach(event => {
          content += `- ${event}\n`;
        });
        content += '\n';
      }
    });
  }

  if (exportOptions.imageBoard && currentProject.imageBoard.length > 0) {
    content += '## イメージボード\n\n';
    currentProject.imageBoard.forEach((image, index) => {
      content += `### ${index + 1}. ${image.title} (${image.category})\n\n`;
      if (image.description) content += `${image.description}\n\n`;
      content += `![${image.title}](${image.url})\n\n`;
    });
  }

  if (exportOptions.draft) {
    // すべての章の草案を結合
    const allDrafts = currentProject.chapters
      .map((chapter, index) => {
        const chapterDraft = chapter.draft || '';
        if (chapterDraft.trim()) {
          return `### 第${index + 1}章: ${chapter.title}\n\n${chapterDraft}`;
        }
        return null;
      })
      .filter((draft): draft is string => draft !== null);

    // プロジェクト全体の草案がある場合は追加
    const projectDraft = currentProject.draft?.trim() || '';

    if (allDrafts.length > 0 || projectDraft) {
      content += '## 草案\n\n';

      // 章の草案を追加
      if (allDrafts.length > 0) {
        content += allDrafts.join('\n\n') + '\n\n';
      }

      // プロジェクト全体の草案がある場合は追加
      if (projectDraft && !allDrafts.some(d => d.includes(projectDraft))) {
        content += `${projectDraft}\n\n`;
      }
    }
  }

  if (exportOptions.glossary && currentProject.glossary && currentProject.glossary.length > 0) {
    content += '## 用語集\n\n';
    currentProject.glossary.forEach(term => {
      content += `### ${term.term}`;
      if (term.reading) content += ` (${term.reading})`;
      content += ` [${term.category}]\n\n`;
      content += `**定義**: ${term.definition}\n\n`;
      if (term.notes) content += `**備考**: ${term.notes}\n\n`;
    });
  }

  if (exportOptions.relationships && currentProject.relationships && currentProject.relationships.length > 0) {
    content += '## キャラクター相関図\n\n';
    currentProject.relationships.forEach(rel => {
      const fromChar = currentProject.characters.find(c => c.id === rel.from);
      const toChar = currentProject.characters.find(c => c.id === rel.to);
      const fromName = fromChar?.name || rel.from;
      const toName = toChar?.name || rel.to;
      content += `### ${fromName} → ${toName}\n\n`;
      content += `**関係性**: ${rel.type} (強度: ${rel.strength}/10)\n\n`;
      if (rel.description) content += `**説明**: ${rel.description}\n\n`;
      if (rel.notes) content += `**備考**: ${rel.notes}\n\n`;
    });
  }

  if (exportOptions.timeline && currentProject.timeline && currentProject.timeline.length > 0) {
    content += '## タイムライン\n\n';
    const sortedTimeline = [...currentProject.timeline].sort((a, b) => a.order - b.order);
    sortedTimeline.forEach(event => {
      content += `### ${event.order}. ${event.title} [${event.category}]\n\n`;
      if (event.date) content += `**日付**: ${event.date}\n\n`;
      content += `${event.description}\n\n`;
      if (event.characterIds && event.characterIds.length > 0) {
        const charNames = event.characterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .join(', ');
        content += `**関連キャラクター**: ${charNames}\n\n`;
      }
      if (event.chapterId) {
        const chapter = currentProject.chapters.find(c => c.id === event.chapterId);
        if (chapter) content += `**関連章**: ${chapter.title}\n\n`;
      }
    });
  }

  if (exportOptions.worldSettings && currentProject.worldSettings && currentProject.worldSettings.length > 0) {
    content += '## 世界観設定\n\n';
    currentProject.worldSettings.forEach(setting => {
      content += `### ${setting.title} [${setting.category}]\n\n`;
      content += `${setting.content}\n\n`;
      if (setting.tags && setting.tags.length > 0) {
        content += `**タグ**: ${setting.tags.join(', ')}\n\n`;
      }
    });
  }

  if (exportOptions.foreshadowings && currentProject.foreshadowings && currentProject.foreshadowings.length > 0) {
    const statusLabels: Record<string, string> = { planted: '設置済み', hinted: '進行中', resolved: '回収済み', abandoned: '破棄' };
    const categoryLabels: Record<string, string> = { character: 'キャラクター', plot: 'プロット', world: '世界観', mystery: 'ミステリー', relationship: '人間関係', other: 'その他' };
    const importanceLabels: Record<string, string> = { high: '★★★高', medium: '★★☆中', low: '★☆☆低' };
    const pointTypeLabels: Record<string, string> = { plant: '📍設置', hint: '💡ヒント', payoff: '🎯回収' };

    content += '## 伏線トラッカー\n\n';
    currentProject.foreshadowings.forEach(foreshadowing => {
      content += `### ${foreshadowing.title}\n\n`;
      content += `**カテゴリ**: ${categoryLabels[foreshadowing.category] || foreshadowing.category}\n\n`;
      content += `**ステータス**: ${statusLabels[foreshadowing.status] || foreshadowing.status}\n\n`;
      content += `**重要度**: ${importanceLabels[foreshadowing.importance] || foreshadowing.importance}\n\n`;
      content += `${foreshadowing.description}\n\n`;

      if (foreshadowing.points && foreshadowing.points.length > 0) {
        content += '#### ポイント\n\n';
        foreshadowing.points.forEach(point => {
          const chapter = currentProject.chapters.find(c => c.id === point.chapterId);
          const chapterTitle = chapter?.title || '不明な章';
          content += `- **${pointTypeLabels[point.type] || point.type}**: ${point.description} (${chapterTitle})\n`;
          if (point.lineReference) content += `  - 引用: 「${point.lineReference}」\n`;
        });
        content += '\n';
      }

      if (foreshadowing.relatedCharacterIds && foreshadowing.relatedCharacterIds.length > 0) {
        const charNames = foreshadowing.relatedCharacterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .join(', ');
        content += `**関連キャラクター**: ${charNames}\n\n`;
      }

      if (foreshadowing.plannedPayoffChapterId) {
        const chapter = currentProject.chapters.find(c => c.id === foreshadowing.plannedPayoffChapterId);
        if (chapter) content += `**回収予定章**: ${chapter.title}\n\n`;
        if (foreshadowing.plannedPayoffDescription) content += `**回収予定方法**: ${foreshadowing.plannedPayoffDescription}\n\n`;
      }

      if (foreshadowing.tags && foreshadowing.tags.length > 0) {
        content += `**タグ**: ${foreshadowing.tags.join(', ')}\n\n`;
      }
      if (foreshadowing.notes) content += `**メモ**: ${foreshadowing.notes}\n\n`;
    });

    // 伏線サマリー
    const unresolvedCount = currentProject.foreshadowings.filter(f => f.status === 'planted' || f.status === 'hinted').length;
    const resolvedCount = currentProject.foreshadowings.filter(f => f.status === 'resolved').length;
    content += `> **伏線サマリー**: 全${currentProject.foreshadowings.length}件 / 回収済み${resolvedCount}件 / 未回収${unresolvedCount}件\n\n`;
  }

  if (exportOptions.memo) {
    const memoStorageKey = currentProject ? `toolsSidebarMemo:${currentProject.id}` : 'toolsSidebarMemo:global';
    try {
      const savedMemo = localStorage.getItem(memoStorageKey);
      if (savedMemo) {
        const memoData = JSON.parse(savedMemo) as Record<string, string>;
        const memoLabels: Record<string, string> = {
          ideas: 'アイデア',
          tasks: 'タスク',
          notes: 'メモ',
        };
        const hasMemo = Object.values(memoData).some(v => v && v.trim().length > 0);
        if (hasMemo) {
          content += '## クイックメモ\n\n';
          Object.entries(memoData).forEach(([key, value]) => {
            if (value && value.trim().length > 0) {
              content += `### ${memoLabels[key] || key}\n\n${value}\n\n`;
            }
          });
        }
      }
    } catch (error) {
      console.error('メモ読み込みエラー:', error);
    }
  }

  return content;
}

export function buildExportHtml(currentProject: Project, exportOptions: ExportContentOptions): string {

  // サイドバーナビ生成
  let navHtml = '';
  if (exportOptions.basicInfo && (currentProject.mainGenre || currentProject.subGenre || currentProject.targetReader || currentProject.projectTheme)) navHtml += '\n        <a href="#basic-info">基本情報</a>';
  if (exportOptions.characters && currentProject.characters.length > 0) navHtml += '\n        <a href="#characters">キャラクター</a>';
  if (exportOptions.plot && (currentProject.plot.theme || currentProject.plot.setting || currentProject.plot.hook || currentProject.plot.protagonistGoal || currentProject.plot.mainObstacle || currentProject.plot.ending)) navHtml += '\n        <a href="#plot">プロット</a>';
  if (exportOptions.synopsis && currentProject.synopsis) navHtml += '\n        <a href="#synopsis">あらすじ</a>';
  if (exportOptions.chapters && currentProject.chapters.length > 0) navHtml += '\n        <a href="#chapters">章立て</a>';
  if (exportOptions.imageBoard && currentProject.imageBoard.length > 0) navHtml += '\n        <a href="#image-board">イメージボード</a>';
  if (exportOptions.draft && (currentProject.chapters.some(c => c.draft?.trim()) || !!(currentProject.draft?.trim()))) navHtml += '\n        <a href="#draft">草案</a>';
  if (exportOptions.glossary && currentProject.glossary && currentProject.glossary.length > 0) navHtml += '\n        <a href="#glossary">用語集</a>';
  if (exportOptions.relationships && currentProject.relationships && currentProject.relationships.length > 0) navHtml += '\n        <a href="#relationships">相関図</a>';
  if (exportOptions.timeline && currentProject.timeline && currentProject.timeline.length > 0) navHtml += '\n        <a href="#timeline">タイムライン</a>';
  if (exportOptions.worldSettings && currentProject.worldSettings && currentProject.worldSettings.length > 0) navHtml += '\n        <a href="#world-settings">世界観</a>';
  if (exportOptions.foreshadowings && currentProject.foreshadowings && currentProject.foreshadowings.length > 0) navHtml += '\n        <a href="#foreshadowings">伏線</a>';

  let content = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(currentProject.title)}</title>
  <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html { scroll-behavior: smooth; }
      body {
          font-family: 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Hiragino Sans', Meiryo, sans-serif;
          line-height: 1.6;
          color: #333;
          background-color: #f5f6fa;
      }
      .layout { display: flex; min-height: 100vh; }
      .sidebar {
          width: 240px;
          min-width: 240px;
          background: #2c3e50;
          position: sticky;
          top: 0;
          height: 100vh;
          overflow-y: auto;
          flex-shrink: 0;
      }
      .sidebar-header {
          padding: 20px 16px;
          border-bottom: 1px solid rgba(255,255,255,0.1);
      }
      .sidebar-header h1 {
          font-size: 0.9em;
          color: #ecf0f1;
          line-height: 1.4;
          word-break: break-all;
          font-weight: bold;
      }
      .sidebar nav { padding: 8px 0; }
      .sidebar a {
          display: block;
          padding: 9px 16px;
          color: #bdc3c7;
          text-decoration: none;
          font-size: 0.875em;
          border-left: 3px solid transparent;
          transition: all 0.15s;
      }
      .sidebar a:hover {
          background: rgba(255,255,255,0.08);
          border-left-color: #e74c3c;
          color: #ecf0f1;
      }
      .main {
          flex: 1;
          padding: 32px 40px;
          max-width: 960px;
          background: #fff;
          min-height: 100vh;
      }
      .page-header { margin-bottom: 32px; }
      .page-header h1 {
          font-size: 2em;
          color: #2c3e50;
          border-bottom: 3px solid #e74c3c;
          padding-bottom: 12px;
      }
      .page-desc { color: #7f8c8d; margin-top: 10px; font-style: italic; }
      h2 {
          color: #34495e;
          border-bottom: 2px solid #3498db;
          padding-bottom: 6px;
          margin-top: 40px;
          margin-bottom: 16px;
          font-size: 1.4em;
      }
      h3 { color: #2c3e50; margin-top: 16px; margin-bottom: 8px; }
      h4 { color: #34495e; margin-top: 12px; margin-bottom: 6px; }
      p { margin: 6px 0; }
      ul { padding-left: 20px; }
      li { margin: 4px 0; }
      .char-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
          gap: 16px;
          margin: 16px 0 24px;
      }
      .char-card {
          background: #f8f9fa;
          border-radius: 10px;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
      }
      .char-card img {
          width: 100%;
          height: 170px;
          object-fit: cover;
          display: block;
      }
      .char-placeholder {
          width: 100%;
          height: 170px;
          background: linear-gradient(135deg, #ecf0f1, #d5d8dc);
          display: flex;
          align-items: center;
          justify-content: center;
      }
      .char-card-body { padding: 12px; }
      .char-card-body h3 { font-size: 0.9em; margin: 0 0 2px; }
      .char-card-body .role { font-size: 0.78em; color: #7f8c8d; margin: 0; }
      .character-card {
          background-color: #f8f9fa;
          border-left: 4px solid #e74c3c;
          padding: 15px;
          margin: 10px 0;
          border-radius: 0 5px 5px 0;
      }
      .plot-item {
          background-color: #ecf0f1;
          padding: 10px;
          margin: 5px 0;
          border-radius: 5px;
      }
      .chapter-item {
          background-color: #f1f2f6;
          padding: 15px;
          margin: 10px 0;
          border-radius: 5px;
          border-left: 4px solid #3498db;
      }
      .draft-content {
          background-color: #fff5f5;
          padding: 20px;
          border-radius: 5px;
          border: 1px solid #ffebee;
          white-space: pre-wrap;
      }
      ruby rt { font-size: 0.5em; }
      .emphasis-dots {
          text-emphasis: filled sesame;
          -webkit-text-emphasis: filled sesame;
      }
      .summary { color: #7f8c8d; font-style: italic; }
      .metadata {
          background-color: #f8f9fa;
          padding: 15px;
          border-radius: 5px;
          margin: 20px 0;
          font-size: 0.9em;
      }
      .footer {
          margin-top: 48px;
          padding-top: 20px;
          border-top: 1px solid #ecf0f1;
          color: #95a5a6;
          font-size: 0.85em;
      }
      @media (max-width: 768px) {
          .layout { flex-direction: column; }
          .sidebar { width: 100%; height: auto; position: relative; }
          .main { padding: 20px 16px; }
          .char-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; }
      }
      @media print {
          .sidebar { display: none; }
          .main { max-width: 100%; padding: 0; }
      }
  </style>
</head>
<body>
  <div class="layout">
      <aside class="sidebar">
          <div class="sidebar-header">
              <h1>${escapeHtml(currentProject.title)}</h1>
          </div>
          <nav>${navHtml}
          </nav>
      </aside>
      <main class="main">
          <div class="page-header">
              <h1>${escapeHtml(currentProject.title)}</h1>${currentProject.description ? `
              <p class="page-desc">${escapeHtml(currentProject.description)}</p>` : ''}
          </div>`;

  if (exportOptions.basicInfo) {
    if (currentProject.mainGenre || currentProject.subGenre || currentProject.targetReader || currentProject.projectTheme) {
      content += `
  <h2 id="basic-info">基本情報</h2>
  <div class="metadata">`;
      if (currentProject.mainGenre) content += `
      <p><strong>メインジャンル:</strong> ${escapeHtml(currentProject.mainGenre)}</p>`;
      if (currentProject.subGenre) content += `
      <p><strong>サブジャンル:</strong> ${escapeHtml(currentProject.subGenre)}</p>`;
      if (currentProject.targetReader) content += `
      <p><strong>読者層:</strong> ${escapeHtml(currentProject.targetReader)}</p>`;
      if (currentProject.projectTheme) content += `
      <p><strong>プロジェクトテーマ:</strong> ${escapeHtml(currentProject.projectTheme)}</p>`;
      content += `
  </div>`;
    }
  }

  if (exportOptions.characters && currentProject.characters.length > 0) {
    content += `
  <h2 id="characters">キャラクター一覧</h2>`;

    if (exportOptions.htmlIncludeImages) {
      content += `
  <div class="char-grid">`;
      currentProject.characters.forEach(char => {
        content += `
    <div class="char-card">`;
        if (char.image) {
          content += `
      <img src="${escapeHtml(char.image)}" alt="${escapeHtml(char.name)}" loading="lazy">`;
        } else {
          content += `
      <div class="char-placeholder">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#aaa" stroke-width="1.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
      </div>`;
        }
        content += `
      <div class="char-card-body">
        <h3>${escapeHtml(char.name)}</h3>
        <p class="role">${escapeHtml(char.role)}</p>
      </div>
    </div>`;
      });
      content += `
  </div>`;
    }

    currentProject.characters.forEach(char => {
      content += `
  <div class="character-card">
      <h3>${escapeHtml(char.name)} (${escapeHtml(char.role)})</h3>`;
      if (char.appearance) content += `
      <p><strong>外見:</strong> ${escapeHtml(char.appearance)}</p>`;
      if (char.personality) content += `
      <p><strong>性格:</strong> ${escapeHtml(char.personality)}</p>`;
      if (char.background) content += `
      <p><strong>背景:</strong> ${escapeHtml(char.background)}</p>`;
      if (char.speechStyle) content += `
      <p><strong>口調:</strong> ${escapeHtml(char.speechStyle)}</p>`;
      content += `
  </div>`;
    });
  }

  if (exportOptions.plot && (currentProject.plot.theme || currentProject.plot.setting || currentProject.plot.hook || currentProject.plot.protagonistGoal || currentProject.plot.mainObstacle || currentProject.plot.ending)) {
    content += `
  <h2 id="plot">プロット</h2>`;
    if (currentProject.plot.theme) content += `
  <div class="plot-item">
      <strong>テーマ:</strong> ${escapeHtml(currentProject.plot.theme)}
  </div>`;
    if (currentProject.plot.setting) content += `
  <div class="plot-item">
      <strong>舞台:</strong> ${escapeHtml(currentProject.plot.setting)}
  </div>`;
    if (currentProject.plot.hook) content += `
  <div class="plot-item">
      <strong>フック:</strong> ${escapeHtml(currentProject.plot.hook)}
  </div>`;
    if (currentProject.plot.protagonistGoal) content += `
  <div class="plot-item">
      <strong>主人公の目標:</strong> ${escapeHtml(currentProject.plot.protagonistGoal)}
  </div>`;
    if (currentProject.plot.mainObstacle) content += `
  <div class="plot-item">
      <strong>主要な障害:</strong> ${escapeHtml(currentProject.plot.mainObstacle)}
  </div>`;
    if (currentProject.plot.ending) content += `
  <div class="plot-item">
      <strong>物語の結末:</strong> ${escapeHtml(currentProject.plot.ending)}
  </div>`;

    // 構成詳細の追加
    if (currentProject.plot.structure) {
      const structureLabel = STRUCTURE_LABELS[currentProject.plot.structure] || currentProject.plot.structure;
      content += `
  <div class="plot-item">
      <strong>プロット構成形式:</strong> ${escapeHtml(structureLabel)}
  </div>`;
    }
    if (currentProject.plot.structure === 'kishotenketsu') {
      if (currentProject.plot.ki) content += `
  <div class="plot-item">
      <strong>起（導入）:</strong> ${escapeHtml(currentProject.plot.ki)}
  </div>`;
      if (currentProject.plot.sho) content += `
  <div class="plot-item">
      <strong>承（展開）:</strong> ${escapeHtml(currentProject.plot.sho)}
  </div>`;
      if (currentProject.plot.ten) content += `
  <div class="plot-item">
      <strong>転（転換）:</strong> ${escapeHtml(currentProject.plot.ten)}
  </div>`;
      if (currentProject.plot.ketsu) content += `
  <div class="plot-item">
      <strong>結（結末）:</strong> ${escapeHtml(currentProject.plot.ketsu)}
  </div>`;
    } else if (currentProject.plot.structure === 'three-act') {
      if (currentProject.plot.act1) content += `
  <div class="plot-item">
      <strong>第1幕（導入）:</strong> ${escapeHtml(currentProject.plot.act1)}
  </div>`;
      if (currentProject.plot.act2) content += `
  <div class="plot-item">
      <strong>第2幕（展開）:</strong> ${escapeHtml(currentProject.plot.act2)}
  </div>`;
      if (currentProject.plot.act3) content += `
  <div class="plot-item">
      <strong>第3幕（結末）:</strong> ${escapeHtml(currentProject.plot.act3)}
  </div>`;
    } else if (currentProject.plot.structure === 'four-act') {
      if (currentProject.plot.fourAct1) content += `
  <div class="plot-item">
      <strong>第1幕（秩序）:</strong> ${escapeHtml(currentProject.plot.fourAct1)}
  </div>`;
      if (currentProject.plot.fourAct2) content += `
  <div class="plot-item">
      <strong>第2幕（混沌）:</strong> ${escapeHtml(currentProject.plot.fourAct2)}
  </div>`;
      if (currentProject.plot.fourAct3) content += `
  <div class="plot-item">
      <strong>第3幕（秩序）:</strong> ${escapeHtml(currentProject.plot.fourAct3)}
  </div>`;
      if (currentProject.plot.fourAct4) content += `
  <div class="plot-item">
      <strong>第4幕（混沌）:</strong> ${escapeHtml(currentProject.plot.fourAct4)}
  </div>`;
    } else if (currentProject.plot.structure === 'heroes-journey') {
      if (currentProject.plot.hj1) content += `
  <div class="plot-item">
      <strong>日常の世界:</strong> ${escapeHtml(currentProject.plot.hj1)}
  </div>`;
      if (currentProject.plot.hj2) content += `
  <div class="plot-item">
      <strong>冒険への誘い:</strong> ${escapeHtml(currentProject.plot.hj2)}
  </div>`;
      if (currentProject.plot.hj3) content += `
  <div class="plot-item">
      <strong>境界越え:</strong> ${escapeHtml(currentProject.plot.hj3)}
  </div>`;
      if (currentProject.plot.hj4) content += `
  <div class="plot-item">
      <strong>試練と仲間:</strong> ${escapeHtml(currentProject.plot.hj4)}
  </div>`;
      if (currentProject.plot.hj5) content += `
  <div class="plot-item">
      <strong>最大の試練:</strong> ${escapeHtml(currentProject.plot.hj5)}
  </div>`;
      if (currentProject.plot.hj6) content += `
  <div class="plot-item">
      <strong>報酬:</strong> ${escapeHtml(currentProject.plot.hj6)}
  </div>`;
      if (currentProject.plot.hj7) content += `
  <div class="plot-item">
      <strong>帰路:</strong> ${escapeHtml(currentProject.plot.hj7)}
  </div>`;
      if (currentProject.plot.hj8) content += `
  <div class="plot-item">
      <strong>復活と帰還:</strong> ${escapeHtml(currentProject.plot.hj8)}
  </div>`;
    } else if (currentProject.plot.structure === 'beat-sheet') {
      if (currentProject.plot.bs1) content += `
  <div class="plot-item">
      <strong>導入 (Setup):</strong> ${escapeHtml(currentProject.plot.bs1)}
  </div>`;
      if (currentProject.plot.bs2) content += `
  <div class="plot-item">
      <strong>決断 (Break into Two):</strong> ${escapeHtml(currentProject.plot.bs2)}
  </div>`;
      if (currentProject.plot.bs3) content += `
  <div class="plot-item">
      <strong>試練 (Fun and Games):</strong> ${escapeHtml(currentProject.plot.bs3)}
  </div>`;
      if (currentProject.plot.bs4) content += `
  <div class="plot-item">
      <strong>転換点 (Midpoint):</strong> ${escapeHtml(currentProject.plot.bs4)}
  </div>`;
      if (currentProject.plot.bs5) content += `
  <div class="plot-item">
      <strong>危機 (All Is Lost):</strong> ${escapeHtml(currentProject.plot.bs5)}
  </div>`;
      if (currentProject.plot.bs6) content += `
  <div class="plot-item">
      <strong>クライマックス (Finale):</strong> ${escapeHtml(currentProject.plot.bs6)}
  </div>`;
      if (currentProject.plot.bs7) content += `
  <div class="plot-item">
      <strong>結末 (Final Image):</strong> ${escapeHtml(currentProject.plot.bs7)}
  </div>`;
    } else if (currentProject.plot.structure === 'mystery-suspense') {
      if (currentProject.plot.ms1) content += `
  <div class="plot-item">
      <strong>発端（事件発生）:</strong> ${escapeHtml(currentProject.plot.ms1)}
  </div>`;
      if (currentProject.plot.ms2) content += `
  <div class="plot-item">
      <strong>捜査（初期）:</strong> ${escapeHtml(currentProject.plot.ms2)}
  </div>`;
      if (currentProject.plot.ms3) content += `
  <div class="plot-item">
      <strong>仮説とミスリード:</strong> ${escapeHtml(currentProject.plot.ms3)}
  </div>`;
      if (currentProject.plot.ms4) content += `
  <div class="plot-item">
      <strong>第二の事件/急展開:</strong> ${escapeHtml(currentProject.plot.ms4)}
  </div>`;
      if (currentProject.plot.ms5) content += `
  <div class="plot-item">
      <strong>手がかりの統合:</strong> ${escapeHtml(currentProject.plot.ms5)}
  </div>`;
      if (currentProject.plot.ms6) content += `
  <div class="plot-item">
      <strong>解決（真相解明）:</strong> ${escapeHtml(currentProject.plot.ms6)}
  </div>`;
      if (currentProject.plot.ms7) content += `
  <div class="plot-item">
      <strong>エピローグ:</strong> ${escapeHtml(currentProject.plot.ms7)}
  </div>`;
    }
  }

  if (exportOptions.synopsis && currentProject.synopsis) {
    content += `
  <h2 id="synopsis">あらすじ</h2>
  <div class="draft-content">${escapeHtml(currentProject.synopsis)}</div>`;
  }

  if (exportOptions.chapters && currentProject.chapters.length > 0) {
    content += `
  <h2 id="chapters">章立て</h2>`;
    currentProject.chapters.forEach((chapter, index) => {
      content += `
  <div class="chapter-item">
      <h3>第${index + 1}章: ${escapeHtml(chapter.title)}</h3>`;
      if (chapter.summary) content += `
      <p class="summary"><strong>あらすじ:</strong> ${escapeHtml(chapter.summary)}</p>`;
      if (chapter.setting) content += `
      <p><strong>設定・場所:</strong> ${escapeHtml(chapter.setting)}</p>`;
      if (chapter.mood) content += `
      <p><strong>雰囲気・ムード:</strong> ${escapeHtml(chapter.mood)}</p>`;
      if (chapter.keyEvents && chapter.keyEvents.length > 0) {
        content += `
      <p><strong>重要な出来事:</strong></p>
      <ul>`;
        chapter.keyEvents.forEach(event => {
          content += `
          <li>${escapeHtml(event)}</li>`;
        });
        content += `
      </ul>`;
      }
      content += `
  </div>`;
    });
  }

  if (exportOptions.imageBoard && currentProject.imageBoard.length > 0) {
    content += `
  <h2 id="image-board">イメージボード</h2>`;
    currentProject.imageBoard.forEach((image, index) => {
      content += `
  <div class="character-card" style="margin-bottom: 20px;">
      <h3>${index + 1}. ${escapeHtml(image.title)} (${escapeHtml(image.category)})</h3>`;
      if (image.description) content += `
      <p><strong>説明:</strong> ${escapeHtml(image.description)}</p>`;
      // URLは検証済みと仮定するが、alt属性はエスケープ
      content += `
      <img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.title)}" style="max-width: 100%; height: auto; margin-top: 10px; border-radius: 5px;">
  </div>`;
    });
  }

  if (exportOptions.draft) {
    // すべての章の草案を結合
    const allDrafts = currentProject.chapters
      .map((chapter, index) => {
        const chapterDraft = chapter.draft || '';
        if (chapterDraft.trim()) {
          return `<h3>第${index + 1}章: ${escapeHtml(chapter.title)}</h3>
  <div class="draft-content">${rubyNotationToHtml(chapterDraft, escapeHtml)}</div>`;
        }
        return null;
      })
      .filter((draft): draft is string => draft !== null);

    // プロジェクト全体の草案がある場合は追加
    const projectDraft = currentProject.draft?.trim() || '';

    if (allDrafts.length > 0 || projectDraft) {
      content += `
  <h2 id="draft">草案</h2>`;

      // 章の草案を追加
      if (allDrafts.length > 0) {
        content += allDrafts.join('\n');
      }

      // プロジェクト全体の草案がある場合は追加
      if (projectDraft && !allDrafts.some(d => d.includes(rubyNotationToHtml(projectDraft, escapeHtml)))) {
        content += `
  <div class="draft-content">${rubyNotationToHtml(projectDraft, escapeHtml)}</div>`;
      }
    }
  }

  if (exportOptions.glossary && currentProject.glossary && currentProject.glossary.length > 0) {
    content += `
  <h2 id="glossary">用語集</h2>`;
    currentProject.glossary.forEach(term => {
      content += `
  <div class="character-card">
      <h3>${escapeHtml(term.term)}`;
      if (term.reading) content += ` (${escapeHtml(term.reading)})`;
      content += ` [${escapeHtml(term.category)}]</h3>
      <p><strong>定義:</strong> ${escapeHtml(term.definition)}</p>`;
      if (term.notes) content += `
      <p><strong>備考:</strong> ${escapeHtml(term.notes)}</p>`;
      content += `
  </div>`;
    });
  }

  if (exportOptions.relationships && currentProject.relationships && currentProject.relationships.length > 0) {
    content += `
  <h2 id="relationships">キャラクター相関図</h2>`;
    currentProject.relationships.forEach(rel => {
      const fromChar = currentProject.characters.find(c => c.id === rel.from);
      const toChar = currentProject.characters.find(c => c.id === rel.to);
      const fromName = fromChar?.name || rel.from;
      const toName = toChar?.name || rel.to;
      content += `
  <div class="plot-item">
      <h3>${escapeHtml(fromName)} → ${escapeHtml(toName)}</h3>
      <p><strong>関係性:</strong> ${escapeHtml(rel.type)} (強度: ${rel.strength}/10)</p>`;
      if (rel.description) content += `
      <p><strong>説明:</strong> ${escapeHtml(rel.description)}</p>`;
      if (rel.notes) content += `
      <p><strong>備考:</strong> ${escapeHtml(rel.notes)}</p>`;
      content += `
  </div>`;
    });
  }

  if (exportOptions.timeline && currentProject.timeline && currentProject.timeline.length > 0) {
    content += `
  <h2 id="timeline">タイムライン</h2>`;
    const sortedTimeline = [...currentProject.timeline].sort((a, b) => a.order - b.order);
    sortedTimeline.forEach(event => {
      content += `
  <div class="chapter-item">
      <h3>${event.order}. ${escapeHtml(event.title)} [${escapeHtml(event.category)}]</h3>`;
      if (event.date) content += `
      <p><strong>日付:</strong> ${escapeHtml(event.date)}</p>`;
      content += `
      <p>${escapeHtml(event.description)}</p>`;
      if (event.characterIds && event.characterIds.length > 0) {
        const charNames = event.characterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .map(name => escapeHtml(name))
          .join(', ');
        content += `
      <p><strong>関連キャラクター:</strong> ${charNames}</p>`;
      }
      if (event.chapterId) {
        const chapter = currentProject.chapters.find(c => c.id === event.chapterId);
        if (chapter) content += `
      <p><strong>関連章:</strong> ${escapeHtml(chapter.title)}</p>`;
      }
      content += `
  </div>`;
    });
  }

  if (exportOptions.worldSettings && currentProject.worldSettings && currentProject.worldSettings.length > 0) {
    content += `
  <h2 id="world-settings">世界観設定</h2>`;
    currentProject.worldSettings.forEach(setting => {
      content += `
  <div class="character-card">
      <h3>${escapeHtml(setting.title)} [${escapeHtml(setting.category)}]</h3>
      <div class="draft-content">${escapeHtml(setting.content)}</div>`;
      if (setting.tags && setting.tags.length > 0) {
        const escapedTags = setting.tags.map(t => escapeHtml(t));
        content += `
      <p><strong>タグ:</strong> ${escapedTags.map(t => `<span style="background: #e8e8e8; padding: 2px 6px; border-radius: 3px; margin-right: 4px;">#${t}</span>`).join(' ')}</p>`;
      }
      content += `
  </div>`;
    });
  }

  if (exportOptions.foreshadowings && currentProject.foreshadowings && currentProject.foreshadowings.length > 0) {
    const statusLabels: Record<string, string> = { planted: '設置済み', hinted: '進行中', resolved: '回収済み', abandoned: '破棄' };
    const categoryLabels: Record<string, string> = { character: 'キャラクター', plot: 'プロット', world: '世界観', mystery: 'ミステリー', relationship: '人間関係', other: 'その他' };
    const importanceLabels: Record<string, string> = { high: '★★★高', medium: '★★☆中', low: '★☆☆低' };
    const pointTypeLabels: Record<string, string> = { plant: '📍設置', hint: '💡ヒント', payoff: '🎯回収' };
    const statusColors: Record<string, string> = { planted: '#3498db', hinted: '#f39c12', resolved: '#27ae60', abandoned: '#7f8c8d' };

    content += `
  <h2 id="foreshadowings">伏線トラッカー</h2>`;
    currentProject.foreshadowings.forEach(foreshadowing => {
      content += `
  <div class="character-card" style="border-left-color: ${statusColors[foreshadowing.status] || '#e74c3c'};">
      <h3>${escapeHtml(foreshadowing.title)}</h3>
      <div style="display: flex; gap: 10px; margin-bottom: 10px; flex-wrap: wrap;">
          <span style="background-color: ${statusColors[foreshadowing.status] || '#e74c3c'}; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.8em;">
              ${escapeHtml(statusLabels[foreshadowing.status] || foreshadowing.status)}
          </span>
          <span style="background-color: #ecf0f1; padding: 2px 8px; border-radius: 4px; font-size: 0.8em;">
              ${escapeHtml(categoryLabels[foreshadowing.category] || foreshadowing.category)}
          </span>
          <span style="font-size: 0.8em; color: ${foreshadowing.importance === 'high' ? '#e74c3c' : foreshadowing.importance === 'medium' ? '#f39c12' : '#7f8c8d'};">
              ${escapeHtml(importanceLabels[foreshadowing.importance] || foreshadowing.importance)}
          </span>
      </div>
      <p>${escapeHtml(foreshadowing.description)}</p>`;

      if (foreshadowing.points && foreshadowing.points.length > 0) {
        content += `
      <h4 style="margin-top: 15px;">ポイント</h4>
      <ul style="list-style: none; padding-left: 0;">`;
        foreshadowing.points.forEach(point => {
          const chapter = currentProject.chapters.find(c => c.id === point.chapterId);
          const chapterTitle = chapter?.title || '不明な章';
          content += `
          <li style="margin-bottom: 8px; padding: 8px; background: #f8f9fa; border-radius: 4px;">
              <strong>${escapeHtml(pointTypeLabels[point.type] || point.type)}</strong>: ${escapeHtml(point.description)}
              <span style="color: #7f8c8d; font-size: 0.9em;"> (${escapeHtml(chapterTitle)})</span>`;
          if (point.lineReference) {
            content += `
              <div style="margin-top: 4px; font-style: italic; color: #7f8c8d;">「${escapeHtml(point.lineReference)}」</div>`;
          }
          content += `
          </li>`;
        });
        content += `
      </ul>`;
      }

      if (foreshadowing.relatedCharacterIds && foreshadowing.relatedCharacterIds.length > 0) {
        const charNames = foreshadowing.relatedCharacterIds
          .map(id => currentProject.characters.find(c => c.id === id)?.name || id)
          .map(name => escapeHtml(name))
          .join(', ');
        content += `
      <p><strong>関連キャラクター:</strong> ${charNames}</p>`;
      }

      if (foreshadowing.plannedPayoffChapterId) {
        const chapter = currentProject.chapters.find(c => c.id === foreshadowing.plannedPayoffChapterId);
        if (chapter) {
          content += `
      <p><strong>回収予定章:</strong> ${escapeHtml(chapter.title)}</p>`;
        }
        if (foreshadowing.plannedPayoffDescription) {
          content += `
      <p><strong>回収予定方法:</strong> ${escapeHtml(foreshadowing.plannedPayoffDescription)}</p>`;
        }
      }

      if (foreshadowing.tags && foreshadowing.tags.length > 0) {
        const escapedTags = foreshadowing.tags.map(t => escapeHtml(t));
        content += `
      <p><strong>タグ:</strong> ${escapedTags.map(t => `<span style="background: #e8e8e8; padding: 2px 6px; border-radius: 3px; margin-right: 4px;">#${t}</span>`).join(' ')}</p>`;
      }
      if (foreshadowing.notes) {
        content += `
      <p><strong>メモ:</strong> ${escapeHtml(foreshadowing.notes)}</p>`;
      }
      content += `
  </div>`;
    });

    // 伏線サマリー
    const unresolvedCount = currentProject.foreshadowings.filter(f => f.status === 'planted' || f.status === 'hinted').length;
    const resolvedCount = currentProject.foreshadowings.filter(f => f.status === 'resolved').length;
    content += `
  <div class="metadata" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white;">
      <p><strong>伏線サマリー:</strong> 全${currentProject.foreshadowings.length}件 / 回収済み${resolvedCount}件 / 未回収${unresolvedCount}件</p>
  </div>`;
  }

  if (exportOptions.memo) {
    const memoStorageKey = currentProject ? `toolsSidebarMemo:${currentProject.id}` : 'toolsSidebarMemo:global';
    try {
      const savedMemo = localStorage.getItem(memoStorageKey);
      if (savedMemo) {
        const memoData = JSON.parse(savedMemo) as Record<string, string>;
        const memoLabels: Record<string, string> = {
          ideas: 'アイデア',
          tasks: 'タスク',
          notes: 'メモ',
        };
        const hasMemo = Object.values(memoData).some(v => v && v.trim().length > 0);
        if (hasMemo) {
          content += `
  <h2 id="memo">クイックメモ</h2>`;
          Object.entries(memoData).forEach(([key, value]) => {
            if (value && value.trim().length > 0) {
              content += `
  <div class="character-card">
      <h3>${escapeHtml(memoLabels[key] || key)}</h3>
      <div class="draft-content">${escapeHtml(value)}</div>
  </div>`;
            }
          });
        }
      }
    } catch (error) {
      console.error('メモ読み込みエラー:', error);
    }
  }

  // 日付を安全に変換
  const createdAtDate = currentProject.createdAt instanceof Date ? currentProject.createdAt : new Date(currentProject.createdAt);
  const updatedAtDate = currentProject.updatedAt instanceof Date ? currentProject.updatedAt : new Date(currentProject.updatedAt);

  content += `
  <div class="footer">
      <p><strong>作成日:</strong> ${createdAtDate.toLocaleDateString('ja-JP')}</p>
      <p><strong>更新日:</strong> ${updatedAtDate.toLocaleDateString('ja-JP')}</p>
  </div>
      </main>
  </div>
</body>
</html>`;

  return content;
}
