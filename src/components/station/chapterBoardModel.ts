/**
 * 新UIの章立ての絵コンテ。構成の枠組み（起承転結・三幕構成など）の段階を列にして、章を割り振る。
 * 章の並び順はこれまでどおり project.chapters の順で、段階は Chapter.stage に覚える。
 * ここは React を使わない計算だけを置く。
 */
import type { Chapter } from '../../types/project/chapter';
import type { Project } from '../../types/project/project';

export type StructureKey = NonNullable<Project['plot']['structure']>;

export interface StageDef {
  key: string;
  label: string;
}

export const STRUCTURE_LABELS: Record<StructureKey, string> = {
  kishotenketsu: '起承転結',
  'three-act': '三幕構成',
  'four-act': '四幕構成',
  'heroes-journey': 'ヒーローズ・ジャーニー',
  'beat-sheet': 'ビートシート',
  'mystery-suspense': 'ミステリー・サスペンス',
};

/** 段階の名前。キーは構成の項目名（project.plot のキー）と同じ */
export const STRUCTURE_STAGES: Record<StructureKey, StageDef[]> = {
  kishotenketsu: [
    { key: 'ki', label: '起' },
    { key: 'sho', label: '承' },
    { key: 'ten', label: '転' },
    { key: 'ketsu', label: '結' },
  ],
  'three-act': [
    { key: 'act1', label: '第1幕 導入' },
    { key: 'act2', label: '第2幕 展開' },
    { key: 'act3', label: '第3幕 結末' },
  ],
  'four-act': [
    { key: 'fourAct1', label: '第1幕 秩序' },
    { key: 'fourAct2', label: '第2幕 混沌' },
    { key: 'fourAct3', label: '第3幕 秩序' },
    { key: 'fourAct4', label: '第4幕 混沌' },
  ],
  'heroes-journey': [
    { key: 'hj1', label: '日常の世界' },
    { key: 'hj2', label: '冒険への誘い' },
    { key: 'hj3', label: '境界越え' },
    { key: 'hj4', label: '試練と仲間' },
    { key: 'hj5', label: '最大の試練' },
    { key: 'hj6', label: '報酬' },
    { key: 'hj7', label: '帰路' },
    { key: 'hj8', label: '復活と帰還' },
  ],
  'beat-sheet': [
    { key: 'bs1', label: '導入' },
    { key: 'bs2', label: '決断' },
    { key: 'bs3', label: '試練' },
    { key: 'bs4', label: '転換点' },
    { key: 'bs5', label: '危機' },
    { key: 'bs6', label: 'クライマックス' },
    { key: 'bs7', label: '結末' },
  ],
  'mystery-suspense': [
    { key: 'ms1', label: '発端' },
    { key: 'ms2', label: '捜査' },
    { key: 'ms3', label: '仮説とミスリード' },
    { key: 'ms4', label: '急展開' },
    { key: 'ms5', label: '手がかりの統合' },
    { key: 'ms6', label: '解決' },
    { key: 'ms7', label: 'エピローグ' },
  ],
};

/** 段階が決まっていない章の列のキー（保存はしない。Chapter.stage が未設定か、今の枠組みに無い値） */
export const NO_STAGE = '';

export interface BoardStage extends StageDef {
  /** 構成の駅で書いたその段階のメモ */
  note: string;
}

/** 作品の構成の枠組みに合った段階の列。枠組みが未選択なら空配列 */
export function boardStages(p: Project): BoardStage[] {
  const structure = p.plot?.structure;
  if (!structure) return [];
  return (STRUCTURE_STAGES[structure] ?? []).map(s => {
    const v = (p.plot as Record<string, unknown>)[s.key];
    return { ...s, note: typeof v === 'string' ? v.trim() : '' };
  });
}

/** 章の段階キー。今の枠組みに無い値は NO_STAGE */
export function stageOf(ch: Chapter, stages: readonly StageDef[]): string {
  return ch.stage && stages.some(s => s.key === ch.stage) ? ch.stage : NO_STAGE;
}

/** 段階の並び順（段階未定は最後） */
function rankOf(key: string, stages: readonly StageDef[]): number {
  const i = stages.findIndex(s => s.key === key);
  return i < 0 ? stages.length : i;
}

/** 段階ごとの章（章の並び順を保つ）。段階未定の列は章があるときだけ最後に付く */
export function boardColumns(p: Project): { stage: BoardStage | null; chapters: Chapter[] }[] {
  const stages = boardStages(p);
  const cols: { stage: BoardStage | null; chapters: Chapter[] }[] = stages.map(s => ({
    stage: s,
    chapters: p.chapters.filter(c => stageOf(c, stages) === s.key),
  }));
  const none = p.chapters.filter(c => stageOf(c, stages) === NO_STAGE);
  if (none.length || !stages.length) cols.push({ stage: null, chapters: none });
  return cols;
}

/**
 * 章を段階へ移す（同じ段階の中の並べ替えにも使う）。beforeId があればその章の前へ、
 * 無ければ移した先の段階の最後へ置く。段階の順と章の順が食い違わないよう、
 * 段階が決まっている章は段階の順に並べ直す（段階未定の章はその場に残す）。
 */
export function moveChapterToStage(
  chapters: readonly Chapter[],
  stages: readonly StageDef[],
  id: string,
  stage: string,
  beforeId: string | null = null,
): Chapter[] {
  const moving = chapters.find(c => c.id === id);
  if (!moving) return [...chapters];
  const moved: Chapter = { ...moving, stage: stage || undefined };
  const rest = chapters.filter(c => c.id !== id);
  let at = beforeId ? rest.findIndex(c => c.id === beforeId) : -1;
  if (at < 0) {
    const sameStage = rest.map(c => stageOf(c, stages)).lastIndexOf(stage);
    if (sameStage >= 0) at = sameStage + 1;
    else if (stage === NO_STAGE) at = rest.length;
    else {
      // その段階に章がまだ無い：前の段階の最後の章の後ろ
      const r = rankOf(stage, stages);
      let last = -1;
      rest.forEach((c, i) => {
        const s = stageOf(c, stages);
        if (s !== NO_STAGE && rankOf(s, stages) < r) last = i;
      });
      at = last + 1;
    }
  }
  const next = [...rest];
  next.splice(at, 0, moved);
  return sortByStage(next, stages);
}

/** 段階の決まった章を段階順に並べ直す。段階未定の章の位置と、同じ段階の中の順は保つ */
export function sortByStage(chapters: readonly Chapter[], stages: readonly StageDef[]): Chapter[] {
  const staged = chapters.filter(c => stageOf(c, stages) !== NO_STAGE);
  const sorted = staged
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rankOf(stageOf(a.c, stages), stages) - rankOf(stageOf(b.c, stages), stages) || a.i - b.i)
    .map(x => x.c);
  let k = 0;
  return chapters.map(c => (stageOf(c, stages) === NO_STAGE ? c : sorted[k++]));
}

/** 並び順から段階を仮に割り振る（章の位置の割合で段階を決める）。段階が決まっている章はそのまま */
export function guessStages(chapters: readonly Chapter[], stages: readonly StageDef[]): Chapter[] {
  if (!stages.length || !chapters.length) return [...chapters];
  const n = chapters.length;
  return chapters.map((c, i) =>
    stageOf(c, stages) !== NO_STAGE ? c : { ...c, stage: stages[Math.min(stages.length - 1, Math.floor((i * stages.length) / n))].key },
  );
}

/** 位置の割合で段階を返す（AIの案に段階が書かれていなかったとき用） */
export function stageByPosition(index: number, count: number, stages: readonly StageDef[]): string {
  if (!stages.length || count <= 0) return NO_STAGE;
  return stages[Math.min(stages.length - 1, Math.floor((index * stages.length) / count))].key;
}

export interface BoardIssues {
  emptyStages: BoardStage[];
  undecided: Chapter[];
}

/** 絵コンテの点検：章の無い段階と、段階が決まっていない章 */
export function boardIssues(p: Project): BoardIssues {
  const stages = boardStages(p);
  return {
    emptyStages: stages.filter(s => !p.chapters.some(c => stageOf(c, stages) === s.key)),
    undecided: stages.length ? p.chapters.filter(c => stageOf(c, stages) === NO_STAGE) : [],
  };
}

/**
 * AIの章立て案の本文から、章ごとに「段階: ○○」の行を拾う。章の見出しは「第N章:」。
 * 名前が段階に合えばそのキーを、合わなければ NO_STAGE を返す（長さは章の数）。
 */
export function extractStagesFromPlan(content: string, chapterCount: number, stages: readonly StageDef[]): string[] {
  const blocks = content.split(/^\s*(?:【)?第\s*\d+\s*章(?:】)?\s*[：:]?/m).slice(1);
  const norm = (s: string) => s.replace(/[\s（）()【】「」]/g, '');
  const out: string[] = [];
  for (let i = 0; i < chapterCount; i++) {
    const m = blocks[i]?.match(/段階[：:]\s*(.+)/);
    const name = m ? norm(m[1]) : '';
    const hit = name
      ? stages.find(s => norm(s.label) === name) ??
        stages.find(s => name.includes(norm(s.label)) || norm(s.label).includes(name))
      : undefined;
    out.push(hit?.key ?? NO_STAGE);
  }
  return out;
}

/** 新UIの章立てAIに付け足す指示。段階の名前を章ごとに書かせる（既存の出力形式は変えない） */
export function stageLineInstruction(stages: readonly StageDef[]): string {
  if (!stages.length) return '';
  return `\n\n【追加の指示】各章の「伏線:」の次の行に、その章が構成のどの段階に当たるかを「段階: 段階名」の形で1行書いてください。段階名は次のどれかをそのまま使うこと：${stages.map(s => s.label).join('、')}`;
}

export interface CastEntry {
  /** Chapter.characters に入っている値そのもの（IDのことも、名前のこともある） */
  entry: string;
  /** 作品の人物に当たれば、その人物 */
  character?: Project['characters'][number];
}

/**
 * 章の登場人物を作品の人物に結びつける。Chapter.characters は本来IDだが、
 * 旧UIのAI生成や端役の手入力では名前が入るので、旧UIの章フォームと同じく
 * ID → 名前の一致 → 名前の部分一致 の順で探し、当たらないものは端役として残す。
 */
export function resolveCastEntry(p: Pick<Project, 'characters'>, entry: string): CastEntry {
  const chars = p.characters ?? [];
  const e = entry.trim();
  const character =
    chars.find(c => c.id === entry) ??
    chars.find(c => c.name && c.name === e) ??
    (e ? chars.find(c => c.name && (c.name.includes(e) || e.includes(c.name))) : undefined);
  return { entry, character };
}

export function resolveCast(p: Pick<Project, 'characters'>, entries: string[] | undefined): CastEntry[] {
  return (entries ?? []).map(e => resolveCastEntry(p, e));
}

/** 表示用の名前の一覧（同じ人物は1回だけ。端役はそのままの名前） */
export function castNames(p: Pick<Project, 'characters'>, entries: string[] | undefined): { name: string; registered: boolean }[] {
  const seen = new Set<string>();
  const out: { name: string; registered: boolean }[] = [];
  for (const { entry, character } of resolveCast(p, entries)) {
    const name = character ? (character.name || '名前なし') : entry.trim();
    const key = character ? `id:${character.id}` : `name:${name}`;
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, registered: !!character });
  }
  return out;
}
