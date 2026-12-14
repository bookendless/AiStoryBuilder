/**
 * 新UI「物語路線図」のモデル。
 *
 * 制作ステップを路線図の駅として並べ、ツールごとに「どの駅の、どの時期に使うか」と
 * 「いつから使えるか」を1か所にまとめる。画面（路線図・駅の道具パネル・出口の点検）は
 * すべてここから組み立てるので、ツールを追加するときはここに1行足せばよい。
 * 判定はすべて作品データだけで行い、AIは呼ばない。
 */
import type { Step } from '../../types/common';
import type { Project } from '../../types/project/project';
import type { FeatureKey } from '../../constants/features';
import { boardIssues } from './chapterBoardModel';

// ---------------------------------------------------------------------------
// 駅
// ---------------------------------------------------------------------------

export type StationKey = 'plot1' | 'character' | 'plot2' | 'synopsis' | 'chapter' | 'draft' | 'review' | 'export';

export interface Station {
  key: StationKey;
  label: string;
  description: string;
  /** この駅に属するステップ */
  steps: Step[];
  /** 路線の色（tailwind の色名ではなく実際の色。線と丸に使う） */
  color: string;
}

export const STATIONS: Station[] = [
  { key: 'plot1', label: '物語の種', description: 'テーマ・舞台・物語の引き', steps: ['plot1'], color: '#8b5cf6' },
  { key: 'character', label: 'キャラクター', description: '人物を作り、声を決める', steps: ['character'], color: '#e0467c' },
  { key: 'plot2', label: '構成', description: '物語の骨組み', steps: ['plot2'], color: '#5b6ee1' },
  { key: 'synopsis', label: 'あらすじ', description: '流れを文章にする', steps: ['synopsis'], color: '#2f8fd8' },
  { key: 'chapter', label: '章立て', description: '章に割り振る', steps: ['chapter'], color: '#13a3a3' },
  { key: 'draft', label: '執筆', description: '本文を書く', steps: ['draft'], color: '#2e9e5b' },
  { key: 'review', label: '分析', description: '作品を点検する', steps: ['review'], color: '#d9831f' },
  { key: 'export', label: '書き出し', description: '完成した作品を出力する', steps: ['export'], color: '#b4532a' },
];

export function stationOfStep(step: Step): Station | null {
  return STATIONS.find(s => s.steps.includes(step)) ?? null;
}

export function stationIndex(key: StationKey): number {
  return STATIONS.findIndex(s => s.key === key);
}

// ---------------------------------------------------------------------------
// 道具
// ---------------------------------------------------------------------------

/** shelf=作品の資料 / lens=作品を検査する / action=AIとの実験・一度きりの作業 */
export type ToolKind = 'shelf' | 'lens' | 'action';

export type ToolId =
  | 'characters'
  | 'imageBoard'
  | 'worldSettings'
  | 'glossary'
  | 'relationships'
  | 'timeline'
  | 'foreshadowings'
  | 'emotionMap'
  | 'consistencyGuard'
  | 'qualityMetrics'
  | 'whatIfLab'
  | 'possessionChat'
  | 'characterDiary'
  | 'chat';

export interface ToolDef {
  label: string;
  kind: ToolKind;
  /** 既存の表示設定（歯車）と連動するもの */
  feature?: FeatureKey;
  /** 使えない理由。使えるときは null */
  requires?: (p: Project) => string | null;
}

const hasDraft = (p: Project) => p.chapters.some(c => !!c.draft?.trim());

export const TOOLS: Record<ToolId, ToolDef> = {
  characters: { label: '人物', kind: 'shelf' },
  imageBoard: { label: 'イメージボード', kind: 'shelf', feature: 'IMAGE_BOARD' },
  worldSettings: { label: '世界観', kind: 'shelf', feature: 'WORLD_SETTINGS' },
  glossary: { label: '用語集', kind: 'shelf', feature: 'GLOSSARY' },
  relationships: {
    label: '相関図', kind: 'shelf', feature: 'RELATIONSHIPS',
    requires: p => (p.characters.length >= 2 ? null : 'キャラクターが2人以上になると使えます'),
  },
  timeline: { label: 'タイムライン', kind: 'shelf', feature: 'TIMELINE' },
  foreshadowings: { label: '伏線トラッカー', kind: 'shelf', feature: 'FORESHADOWINGS' },
  emotionMap: {
    label: '感情マップ', kind: 'lens', feature: 'EMOTION_MAP',
    requires: p => (p.chapters.length > 0 ? null : '章立てを作ると使えます'),
  },
  consistencyGuard: {
    label: '整合性ガード', kind: 'lens', feature: 'CONSISTENCY_GUARD',
    requires: p => (hasDraft(p) ? null : '草案のある章ができると使えます（執筆の駅の後）'),
  },
  qualityMetrics: {
    label: '品質メトリクス', kind: 'lens',
    requires: p => (hasDraft(p) ? null : '草案のある章ができると使えます（執筆の駅の後）'),
  },
  whatIfLab: {
    label: '平行世界ラボ', kind: 'action', feature: 'WHAT_IF_LAB',
    requires: p => (p.chapters.length > 0 ? null : '章立てを作ると使えます'),
  },
  possessionChat: {
    label: '憑依チャット', kind: 'action',
    requires: p => (p.characters.length > 0 ? null : 'キャラクターを作ると使えます'),
  },
  characterDiary: {
    label: '本音日記', kind: 'action',
    requires: p => (p.characters.length > 0 ? null : 'キャラクターを作ると使えます'),
  },
  chat: { label: 'AIチャット相談', kind: 'action' },
};

export type Phase = 'before' | 'during' | 'next' | 'afterChapter';

export const PHASE_LABELS: Record<Phase, string> = {
  before: '始める前に',
  during: '作業中',
  afterChapter: '章を書き終えたら',
  next: '次の駅へ進む前に',
};

export interface StationToolItem {
  tool: ToolId;
  /** この駅で何のために使うか */
  hint: string;
}

/**
 * 駅ごとの道具の並び。各駅の AI 支援パネル（キャラクター提案など）は
 * 「作業中」の先頭に別枠で表示するので、ここには含めない。
 */
export const STATION_TOOLS: Record<StationKey, Partial<Record<Phase, StationToolItem[]>>> = {
  plot1: {
    before: [{ tool: 'imageBoard', hint: '雰囲気の画像を集める' }],
    during: [
      { tool: 'worldSettings', hint: '世界観の基盤を作る' },
      { tool: 'glossary', hint: '生まれた固有名詞を登録する' },
    ],
  },
  character: {
    before: [{ tool: 'imageBoard', hint: '立ち絵や参考画像を見る' }],
    during: [
      { tool: 'relationships', hint: '関係と呼び方を決める' },
      { tool: 'possessionChat', hint: '口調を確かめる' },
    ],
  },
  plot2: {
    before: [{ tool: 'worldSettings', hint: '世界観を見直す' }],
    during: [{ tool: 'timeline', hint: '大きな出来事の順を置く' }],
  },
  synopsis: {
    during: [{ tool: 'timeline', hint: '出来事を時系列に並べる' }],
    next: [{ tool: 'foreshadowings', hint: 'あらすじから伏線の候補を拾う' }],
  },
  chapter: {
    before: [{ tool: 'timeline', hint: '出来事の順を確認する' }],
    during: [
      { tool: 'foreshadowings', hint: '設置章と回収章を決める' },
      { tool: 'emotionMap', hint: '章ごとの起伏を見る' },
      { tool: 'whatIfLab', hint: '展開に迷ったら分岐を試す' },
    ],
  },
  draft: {
    during: [
      { tool: 'characters', hint: '口調や性格を見返す' },
      { tool: 'foreshadowings', hint: '設置と回収を消し込む' },
      { tool: 'possessionChat', hint: '場面での動きを人物に聞く' },
      { tool: 'glossary', hint: '新しい用語を登録する' },
      { tool: 'relationships', hint: '関係の変化を反映する' },
    ],
    afterChapter: [
      { tool: 'consistencyGuard', hint: 'この章の矛盾を点検する' },
      { tool: 'characterDiary', hint: '人物の内面を確かめる' },
      { tool: 'whatIfLab', hint: '次の展開に迷ったら' },
    ],
  },
  review: {
    during: [
      { tool: 'qualityMetrics', hint: '定型表現や反復を章ごとに比べる' },
      { tool: 'emotionMap', hint: '感情の起伏を実測する' },
      { tool: 'consistencyGuard', hint: '全章を点検する' },
      { tool: 'glossary', hint: '表記を揃える' },
    ],
  },
  export: {
    before: [{ tool: 'imageBoard', hint: '書き出しに含める画像を確認する' }],
  },
};

export const PHASE_ORDER: Phase[] = ['before', 'during', 'afterChapter', 'next'];

/** 表示設定（歯車）で隠したものを除いた、この駅の道具 */
export function toolsForStation(
  key: StationKey,
  flags: Partial<Record<FeatureKey, boolean>>,
): { phase: Phase; items: StationToolItem[] }[] {
  const def = STATION_TOOLS[key];
  return PHASE_ORDER.flatMap(phase => {
    const items = (def[phase] ?? []).filter(item => {
      const feature = TOOLS[item.tool].feature;
      return !feature || flags[feature] !== false;
    });
    return items.length ? [{ phase, items }] : [];
  });
}

export function lockReason(tool: ToolId, project: Project | null): string | null {
  if (!project) return 'プロジェクトを開くと使えます';
  return TOOLS[tool].requires?.(project) ?? null;
}

// ---------------------------------------------------------------------------
// 作品の状態
// ---------------------------------------------------------------------------

const PLOT_STRUCTURE_FIELDS: Record<string, (keyof Project['plot'])[]> = {
  kishotenketsu: ['ki', 'sho', 'ten', 'ketsu'],
  'three-act': ['act1', 'act2', 'act3'],
  'four-act': ['fourAct1', 'fourAct2', 'fourAct3', 'fourAct4'],
  'heroes-journey': ['hj1', 'hj2', 'hj3', 'hj4', 'hj5', 'hj6', 'hj7', 'hj8'],
  'beat-sheet': ['bs1', 'bs2', 'bs3', 'bs4', 'bs5', 'bs6', 'bs7'],
  'mystery-suspense': ['ms1', 'ms2', 'ms3', 'ms4', 'ms5', 'ms6', 'ms7'],
};

const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

/** 回収章も回収の記録もない、生きている伏線 */
export function unplannedForeshadowings(p: Project) {
  return (p.foreshadowings ?? []).filter(f =>
    f.status !== 'resolved' &&
    f.status !== 'abandoned' &&
    !f.plannedPayoffChapterId &&
    !f.points.some(pt => pt.type === 'payoff'),
  );
}

export function chaptersWithoutDraft(p: Project) {
  return p.chapters.filter(c => !c.draft?.trim());
}

/** 物語状態を有効にしている作品で、草案はあるが状態が未確定の章 */
export function chaptersWithoutNarrativeState(p: Project) {
  const memory = p.narrativeMemory;
  if (!memory?.enabled) return [];
  const done = new Set(memory.records.map(r => r.chapterId));
  return p.chapters.filter(c => !!c.draft?.trim() && !done.has(c.id));
}

export function openConsistencyIssues(p: Project) {
  const reports = p.consistencyReports ?? [];
  if (!reports.length) return [];
  const latest = reports.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
  return latest.issues.filter(i => i.status === 'open');
}

/** 路線図の駅に付ける「残り」の数。0 は表示しない */
export function stationBadge(key: StationKey, p: Project | null): number {
  if (!p) return 0;
  switch (key) {
    case 'chapter':
      return unplannedForeshadowings(p).length;
    case 'draft':
      return chaptersWithoutNarrativeState(p).length + openConsistencyIssues(p).length;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// 出口の点検
// ---------------------------------------------------------------------------

export type CheckStatus = 'ok' | 'todo' | 'optional';

export interface GateCheck {
  status: CheckStatus;
  text: string;
  /** 解決に使う道具 */
  tool?: ToolId;
  /** 解決のために戻るステップ */
  step?: Step;
}

/** 駅を出るときの点検。止めるためではなく知らせるためのもので、未完了でも進める */
export function gateChecks(key: StationKey, p: Project): GateCheck[] {
  const checks: GateCheck[] = [];
  const c = (cond: boolean, okText: string, todoText: string, extra: Partial<GateCheck> = {}) =>
    checks.push(cond ? { status: 'ok', text: okText } : { status: 'todo', text: todoText, ...extra });

  switch (key) {
    case 'plot1': {
      const plot = p.plot;
      c(filled(plot.theme) && filled(plot.setting), 'テーマと舞台が入っている', 'テーマか舞台が未入力', { step: 'plot1' });
      c(filled(plot.protagonistGoal) && filled(plot.mainObstacle), '主人公の目標と障害が入っている', '主人公の目標か障害が未入力', { step: 'plot1' });
      c(filled(plot.ending), '結末が入っている', '結末が未入力', { step: 'plot1' });
      if (!(p.worldSettings?.length)) checks.push({ status: 'optional', text: '任意：世界観の基盤を作る', tool: 'worldSettings' });
      break;
    }
    case 'character': {
      c(p.characters.length > 0, `キャラクターが${p.characters.length}人いる`, 'キャラクターがまだいない', { step: 'character' });
      if (p.characters.length >= 2) {
        c((p.relationships?.length ?? 0) > 0, '相関図に関係がある', '相関図に関係がまだない', { tool: 'relationships' });
      }
      break;
    }
    case 'plot2': {
      const fields = p.plot.structure ? PLOT_STRUCTURE_FIELDS[p.plot.structure] ?? [] : [];
      const empty = fields.filter(f => !filled(p.plot[f])).length;
      if (!p.plot.structure) checks.push({ status: 'todo', text: '構成テンプレートが未選択', step: 'plot2' });
      else c(empty === 0, '構成の全段階が埋まっている', `構成の${fields.length}段階のうち${empty}段階が未入力`, { step: 'plot2' });
      break;
    }
    case 'synopsis': {
      c(filled(p.synopsis), 'あらすじが入っている', 'あらすじが未入力', { step: 'synopsis' });
      if (!(p.timeline?.length)) checks.push({ status: 'optional', text: '任意：主要な出来事をタイムラインに並べる', tool: 'timeline' });
      if (!(p.foreshadowings?.length)) checks.push({ status: 'optional', text: '任意：あらすじから伏線の候補を拾う', tool: 'foreshadowings' });
      break;
    }
    case 'chapter': {
      const n = p.chapters.length;
      const noSummary = p.chapters.filter(ch => !filled(ch.summary)).length;
      c(n > 0, `${n}章ある`, '章がまだない', { step: 'chapter' });
      if (n > 0) c(noSummary === 0, '全章に概要が入っている', `${n}章のうち${noSummary}章の概要が未入力`, { step: 'chapter' });
      const { emptyStages, undecided } = boardIssues(p);
      if (n > 0 && p.plot.structure) {
        c(emptyStages.length === 0, '構成のすべての段階に章がある', `章がない段階がある（「${emptyStages.map(st => st.label).join('」「')}」）`, { step: 'chapter' });
        if (undecided.length) checks.push({ status: 'todo', text: `${undecided.length}章の段階が未定`, step: 'chapter' });
      }
      const fs = p.foreshadowings ?? [];
      if (fs.length) {
        const un = unplannedForeshadowings(p).length;
        c(un === 0, 'すべての伏線に回収章がある', `伏線${fs.length}件のうち${un}件の回収章が未定`, { tool: 'foreshadowings' });
      }
      break;
    }
    case 'draft': {
      const n = p.chapters.length;
      const noDraft = chaptersWithoutDraft(p).length;
      c(n > 0 && noDraft === 0, '全章に草案がある', `${n}章のうち${noDraft}章に草案がない`, { step: 'draft' });
      const ns = chaptersWithoutNarrativeState(p).length;
      if (p.narrativeMemory?.enabled) c(ns === 0, '物語状態がすべて確定している', `物語状態が未確定の章が${ns}章`, { step: 'draft' });
      const issues = openConsistencyIssues(p).length;
      if (p.consistencyReports?.length) c(issues === 0, '整合性の指摘は残っていない', `整合性の指摘が${issues}件残っている`, { tool: 'consistencyGuard' });
      else if (n - noDraft > 0) checks.push({ status: 'optional', text: '任意：整合性ガードで点検する', tool: 'consistencyGuard' });
      break;
    }
    case 'review': {
      const issues = openConsistencyIssues(p).length;
      if (p.consistencyReports?.length) c(issues === 0, '整合性の指摘は残っていない', `整合性の指摘が${issues}件残っている`, { tool: 'consistencyGuard' });
      c((p.evaluations?.length ?? 0) > 0, 'AI評価を1回以上行った', 'AI評価をまだ行っていない', { step: 'review' });
      break;
    }
    case 'export':
      break;
  }
  return checks;
}

// ---------------------------------------------------------------------------
// 画面の別の場所から道具を開く（路線図の点検 → 右パネルのモーダル）
// ---------------------------------------------------------------------------

export const OPEN_TOOL_EVENT = 'station:open-tool';
export type OpenToolDetail = ToolId | { tool: ToolId; characterId: string };

/** 道具を開く。憑依チャット・本音日記は characterId でその人を開く */
export function requestOpenTool(tool: ToolId, characterId?: string): void {
  const detail: OpenToolDetail = characterId ? { tool, characterId } : tool;
  window.dispatchEvent(new CustomEvent<OpenToolDetail>(OPEN_TOOL_EVENT, { detail }));
}

// ---------------------------------------------------------------------------
// 資料棚（作業画面の横に並べて開く資料）
// ---------------------------------------------------------------------------

export const DOCKABLE_TOOLS = ['characters', 'worldSettings', 'glossary', 'relationships', 'timeline', 'foreshadowings'] as const;
export type DockableTool = (typeof DOCKABLE_TOOLS)[number];

export function isDockable(tool: ToolId): tool is DockableTool {
  return (DOCKABLE_TOOLS as readonly string[]).includes(tool);
}

/** 資料棚が表示される広さか（tailwind の lg と同じ 1024px 以上） */
export function canDock(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches === true;
}

export const OPEN_SHELF_EVENT = 'station:open-shelf';

export function requestOpenShelf(tool: DockableTool): void {
  window.dispatchEvent(new CustomEvent<DockableTool>(OPEN_SHELF_EVENT, { detail: tool }));
}

// ---------------------------------------------------------------------------
// 物語状態の確認画面を開く（執筆の駅の「章を書き終えたら」から）
// ---------------------------------------------------------------------------

export const OPEN_NARRATIVE_EVENT = 'station:open-narrative';

export function requestOpenNarrative(chapterId: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_NARRATIVE_EVENT, { detail: chapterId }));
}

// ---------------------------------------------------------------------------
// 画面の別の場所から駅を移る（右パネルの所見 → 執筆の駅など）
// ---------------------------------------------------------------------------

export const GO_STEP_EVENT = 'station:go-step';

export function requestStep(step: Step): void {
  window.dispatchEvent(new CustomEvent<Step>(GO_STEP_EVENT, { detail: step }));
}

/** 執筆の駅で、この章を開く（執筆の画面は sessionStorage の章を読んで開く） */
export function openChapterInDraft(projectId: string, chapterId: string): void {
  try { sessionStorage.setItem(`draftSelectedChapter_${projectId}`, chapterId); } catch { /* 開けなくても駅は移る */ }
  window.dispatchEvent(new CustomEvent('draftChapterSelected', { detail: { chapterId, projectId, source: 'station' } }));
  requestStep('draft');
}
