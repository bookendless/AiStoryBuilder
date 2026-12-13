/**
 * 章立てAIのプロンプト組み立て（ChapterAssistantPanel から抽出）。
 * 旧UIの章立てパネルと、新UIの章立ての絵コンテで同じプロンプトを使う。
 */
import type { Project } from '../../types/project/project';
import { aiService } from '../aiService';

/** 章立てAIに渡す作品の情報 */
export function buildChapterProjectContext(project: Project | null | undefined) {

    if (!project) {
        return {
            title: '無題',
            description: '一般小説',
            plot: {
                theme: '',
                setting: '',
                structure: '',
                hook: '',
                structureDetails: '',
            },
            characters: [],
            existingChapters: [],
        };
    }

    // プロット構成の詳細情報を構築（章づくりを意識した形式）
    const buildStructureDetails = () => {
        if (!project.plot) return '';

        const {
            structure,
            ki, sho, ten, ketsu,
            act1, act2, act3,
            fourAct1, fourAct2, fourAct3, fourAct4,
            hj1, hj2, hj3, hj4, hj5, hj6, hj7, hj8,
            bs1, bs2, bs3, bs4, bs5, bs6, bs7,
            ms1, ms2, ms3, ms4, ms5, ms6, ms7
        } = project.plot;

        if (structure === 'kishotenketsu') {
            const parts = [];
            if (ki) parts.push(`【起】導入部（1-2章程度）: ${ki}`);
            if (sho) parts.push(`【承】展開部（3-6章程度）: ${sho}`);
            if (ten) parts.push(`【転】転換部（7-8章程度）: ${ten}`);
            if (ketsu) parts.push(`【結】結末部（9-10章程度）: ${ketsu}`);
            return parts.join('\n');
        } else if (structure === 'three-act') {
            const parts = [];
            if (act1) parts.push(`【第1幕】導入部（1-3章程度）: ${act1}`);
            if (act2) parts.push(`【第2幕】展開部（4-8章程度）: ${act2}`);
            if (act3) parts.push(`【第3幕】結末部（9-10章程度）: ${act3}`);
            return parts.join('\n');
        } else if (structure === 'four-act') {
            const parts = [];
            if (fourAct1) parts.push(`【第1幕】秩序（1-2章程度）: ${fourAct1}`);
            if (fourAct2) parts.push(`【第2幕】混沌（3-5章程度）: ${fourAct2}`);
            if (fourAct3) parts.push(`【第3幕】秩序（6-8章程度）: ${fourAct3}`);
            if (fourAct4) parts.push(`【第4幕】混沌（9-10章程度）: ${fourAct4}`);
            return parts.join('\n');
        } else if (structure === 'heroes-journey') {
            const parts = [];
            if (hj1) parts.push(`【日常の世界】（1章程度）: ${hj1}`);
            if (hj2) parts.push(`【冒険への誘い】（1-2章程度）: ${hj2}`);
            if (hj3) parts.push(`【境界越え】（1章程度）: ${hj3}`);
            if (hj4) parts.push(`【試練と仲間】（2-3章程度）: ${hj4}`);
            if (hj5) parts.push(`【最大の試練】（1-2章程度）: ${hj5}`);
            if (hj6) parts.push(`【報酬】（1章程度）: ${hj6}`);
            if (hj7) parts.push(`【帰路】（1-2章程度）: ${hj7}`);
            if (hj8) parts.push(`【復活と帰還】（1章程度）: ${hj8}`);
            return parts.join('\n');
        } else if (structure === 'beat-sheet') {
            const parts = [];
            if (bs1) parts.push(`【導入 (Setup)】（1-2章程度）: ${bs1}`);
            if (bs2) parts.push(`【決断 (Break into Two)】（1章程度）: ${bs2}`);
            if (bs3) parts.push(`【試練 (Fun and Games)】（2-4章程度）: ${bs3}`);
            if (bs4) parts.push(`【転換点 (Midpoint)】（1章程度）: ${bs4}`);
            if (bs5) parts.push(`【危機 (All Is Lost)】（1-2章程度）: ${bs5}`);
            if (bs6) parts.push(`【クライマックス (Finale)】（1-2章程度）: ${bs6}`);
            if (bs7) parts.push(`【結末 (Final Image)】（1章程度）: ${bs7}`);
            return parts.join('\n');
        } else if (structure === 'mystery-suspense') {
            const parts = [];
            if (ms1) parts.push(`【発端（事件発生）】（1章程度）: ${ms1}`);
            if (ms2) parts.push(`【捜査（初期）】（1-2章程度）: ${ms2}`);
            if (ms3) parts.push(`【仮説とミスリード】（2-3章程度）: ${ms3}`);
            if (ms4) parts.push(`【第二の事件/急展開】（1-2章程度）: ${ms4}`);
            if (ms5) parts.push(`【手がかりの統合】（1-2章程度）: ${ms5}`);
            if (ms6) parts.push(`【解決（真相解明）】（1-2章程度）: ${ms6}`);
            if (ms7) parts.push(`【エピローグ】（1章程度）: ${ms7}`);
            return parts.join('\n');
        }

        return '';
    };

    return {
        // 基本情報
        title: project.title || '無題',
        description: project.description || '一般小説',
        mainGenre: project.mainGenre || '',
        subGenre: project.subGenre || project.customSubGenre || '',
        targetReader: project.targetReader || project.customTargetReader || '',
        projectTheme: project.projectTheme || project.theme || project.customTheme || '',
        writingStyle: (() => {
            const ws = project.writingStyle;
            if (!ws) return '';
            const parts = [];
            if (ws.style || ws.customStyle) parts.push(`文体: ${ws.customStyle || ws.style}`);
            if (ws.perspective || ws.customPerspective) parts.push(`人称: ${ws.customPerspective || ws.perspective}`);
            if (ws.tone || ws.customTone) parts.push(`トーン: ${ws.customTone || ws.tone}`);
            return parts.join(', ');
        })(),

        // プロット情報
        plot: {
            theme: project.plot?.theme || '',
            setting: project.plot?.setting || '',
            structure: project.plot?.structure || '',
            hook: project.plot?.hook || '',
            structureDetails: buildStructureDetails(),
        },

        // キャラクター情報（正確なプロパティ参照）
        characters: project.characters.map(c => ({
            name: c.name,
            role: c.role,
            appearance: c.appearance,
            personality: c.personality,
            background: c.background,
            image: c.image ? '画像あり' : '画像なし'
        })),

        // 既存の章情報
        existingChapters: project.chapters.map(c => ({
            title: c.title,
            summary: c.summary,
            setting: c.setting || '',
            mood: c.mood || '',
            keyEvents: c.keyEvents || []
        }))
    };
}

/**
 * 章立てAIのプロンプト。type 'structure' は incompleteStructures（「導入部、結末部」など）に
 * 焦点を当てた補完の章立て。
 */
export function buildChapterPlanPrompt(
  project: Project | null | undefined,
  type: 'basic' | 'structure',
  incompleteStructures = '',
): string {
  const projectContext = buildChapterProjectContext(project);

    if (!projectContext) return '';

    // 既存の章情報をフォーマット
    const existingChapters = projectContext.existingChapters.map((ch: { title: string; summary: string; setting?: string; mood?: string; keyEvents?: string[] }, index: number) => {
        let chapterInfo = `${index + 1}. ${ch.title}: ${ch.summary}`;
        if (ch.setting) chapterInfo += `\n   設定・場所: ${ch.setting}`;
        if (ch.mood) chapterInfo += `\n   雰囲気・ムード: ${ch.mood}`;
        if (ch.keyEvents && ch.keyEvents.length > 0) {
            chapterInfo += `\n   重要な出来事: ${ch.keyEvents.join(', ')}`;
        }
        return chapterInfo;
    }).join('\n') || '既存の章はありません';

    // キャラクター情報をフォーマット
    const characters = projectContext.characters.map((c: { name: string; role: string; appearance: string; personality: string; background: string }) =>
        `・${c.name} (${c.role})\n  外見: ${c.appearance}\n  性格: ${c.personality}\n  背景: ${c.background}`
    ).join('\n') || 'キャラクターが設定されていません';

    if (type === 'structure') {

        return aiService.buildPrompt('chapter', 'generateStructure', {
            title: projectContext.title,
            mainGenre: projectContext.mainGenre || '未設定',
            subGenre: projectContext.subGenre || '未設定',
            targetReader: projectContext.targetReader || '未設定',
            projectTheme: projectContext.projectTheme || '未設定',
            writingStyle: projectContext.writingStyle || '未設定',
            structureDetails: projectContext.plot?.structureDetails || '構成詳細が設定されていません',
            characters: characters,
            existingChapters: existingChapters,
            incompleteStructures,
        });
    } else {
        // 基本AI生成用のプロンプト
        return aiService.buildPrompt('chapter', 'generateBasic', {
            title: projectContext.title,
            mainGenre: projectContext.mainGenre || '未設定',
            subGenre: projectContext.subGenre || '未設定',
            targetReader: projectContext.targetReader || '未設定',
            projectTheme: projectContext.projectTheme || '未設定',
            writingStyle: projectContext.writingStyle || '未設定',
            structureDetails: projectContext.plot?.structureDetails || '構成詳細が設定されていません',
            characters: characters,
            existingChapters: existingChapters,
        });
    }
}
