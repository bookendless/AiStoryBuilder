/**
 * 新UIの構成の駅（ビート盤）。構成の枠組みの段階を横に並べ、上に緊張の曲線を引く。
 * 段階の中身は今までどおり project.plot の各キー（ki, act1, hj3 …）に入る。
 * 枠組みを切り替えても、ほかの枠組みのキーは消さない。
 * ここは React を使わない計算とプロンプト作りだけを置く。
 */
import type { Project } from '../../types/project/project';
import { STRUCTURE_LABELS, STRUCTURE_STAGES, StageDef, StructureKey } from './chapterBoardModel';

export const STAGE_LIMIT = 500;

export const STRUCTURE_KEYS = Object.keys(STRUCTURE_STAGES) as StructureKey[];

/** 段階の色（章立ての盤と同じ並び） */
export const STAGE_COLORS = ['#8b5cf6', '#5b6ee1', '#e0467c', '#2e9e5b', '#d9831f', '#2f8fd8', '#13a3a3', '#b4532a'];

/** 段階ごとの一言の説明と、空欄に出す書き方の手がかり */
export const STAGE_HINTS: Record<string, { desc: string; ph: string }> = {
  ki: { desc: '物語の始まり', ph: '登場人物の紹介、日常の描写、事件の発端' },
  sho: { desc: '事件の発展', ph: '問題の詳細化、新たな登場人物、状況の発展' },
  ten: { desc: '大きな変化', ph: '予想外の展開、大きな転換点、クライマックス' },
  ketsu: { desc: '物語の終結', ph: '問題の解決、人物の成長、新たな始まり' },
  act1: { desc: '状況設定ときっかけ', ph: '主人公の日常、きっかけの事件、旅立ちの決意' },
  act2: { desc: '対立と試練', ph: '試練、仲間と敵、中間点の逆転、最大の危機' },
  act3: { desc: 'クライマックスと結末', ph: '最後の対決、問題の解決、変化した日常' },
  fourAct1: { desc: '安定した日常', ph: '変化の前の世界と、その中の主人公' },
  fourAct2: { desc: '秩序が崩れる', ph: '問題が起き、これまでのやり方が通じなくなる' },
  fourAct3: { desc: '秩序を取り戻す', ph: '解決への取り組み、希望の光、立て直し' },
  fourAct4: { desc: '最後の揺さぶり', ph: '最終的な試練、真の解決、新しい秩序' },
  hj1: { desc: '冒険の前', ph: '主人公の普段の暮らしと、欠けているもの' },
  hj2: { desc: 'きっかけ', ph: '日常を揺さぶる知らせや出来事' },
  hj3: { desc: '未知の世界へ', ph: '引き返せない一歩を踏み出す' },
  hj4: { desc: '仲間と敵', ph: '試練、仲間との出会い、敵の姿' },
  hj5: { desc: 'どん底', ph: '最も大きな危機、象徴的な死と再生' },
  hj6: { desc: '得たもの', ph: '試練を越えて手に入れたもの' },
  hj7: { desc: '戻る道', ph: '日常へ戻る途中の追手や試練' },
  hj8: { desc: '変わった主人公', ph: '最後の試練と、変わった姿での帰還' },
  bs1: { desc: 'Setup', ph: '主人公と世界、テーマの提示、きっかけ' },
  bs2: { desc: 'Break into Two', ph: '主人公が新しい世界へ進むと決める' },
  bs3: { desc: 'Fun and Games', ph: '新しい世界での試行錯誤とサブプロット' },
  bs4: { desc: 'Midpoint', ph: '偽りの勝利か敗北で、賭け金が上がる' },
  bs5: { desc: 'All Is Lost', ph: 'すべてを失ったように見える瞬間' },
  bs6: { desc: 'Finale', ph: '学んだことで最後の問題を解く' },
  bs7: { desc: 'Final Image', ph: '最初の場面と対になる、変化した姿' },
  ms1: { desc: '事件発生', ph: '不可解な事件と、謎の提示' },
  ms2: { desc: '初期の捜査', ph: '状況確認、関係者、最初の手がかり' },
  ms3: { desc: '誤った推理', ph: 'もっともらしい誤答、疑わしい人物' },
  ms4: { desc: '第二の事件', ph: '捜査の行き詰まり、前提を崩す出来事' },
  ms5: { desc: '真相へ', ph: '散らばった手がかりがつながる' },
  ms6: { desc: '真相の開示', ph: '犯人と動機、トリックの説明' },
  ms7: { desc: 'その後', ph: '事件が人物に残したもの' },
};

/** 型どおりの緊張の起伏（0〜100）。曲線をまだ触っていない作品はこれを使う */
export const TYPICAL_TENSION: Record<StructureKey, number[]> = {
  kishotenketsu: [30, 45, 90, 40],
  'three-act': [30, 65, 85],
  'four-act': [25, 60, 45, 90],
  'heroes-journey': [20, 35, 50, 60, 90, 55, 70, 80],
  'beat-sheet': [25, 40, 55, 65, 30, 90, 45],
  'mystery-suspense': [50, 35, 45, 75, 60, 90, 30],
};

export const structureOf = (p: Project): StructureKey => (p.plot?.structure ?? 'kishotenketsu') as StructureKey;
export const stagesOf = (s: StructureKey): StageDef[] => STRUCTURE_STAGES[s] ?? [];
export const stageText = (p: Project, key: string): string => {
  const v = (p.plot as unknown as Record<string, unknown>)?.[key];
  return typeof v === 'string' ? v : '';
};
export const isFilled = (p: Project, key: string) => stageText(p, key).trim().length > 0;
export const hasContent = (p: Project, s: StructureKey) => stagesOf(s).some(st => isFilled(p, st.key));

/** 保存された曲線（段階の数が合わないものは使わない）か、型どおりの起伏 */
export function tensionOf(p: Project, s: StructureKey): number[] {
  const saved = p.plot?.tension?.[s];
  const n = stagesOf(s).length;
  if (Array.isArray(saved) && saved.length === n && saved.every(v => typeof v === 'number' && Number.isFinite(v))) {
    return saved.map(v => Math.max(0, Math.min(100, Math.round(v))));
  }
  return TYPICAL_TENSION[s];
}
export function hasCustomTension(p: Project, s: StructureKey): boolean {
  const saved = p.plot?.tension?.[s];
  return Array.isArray(saved) && saved.length === stagesOf(s).length;
}

export function peakIndex(t: readonly number[]): number {
  let best = 0;
  t.forEach((v, i) => { if (v > t[best]) best = i; });
  return best;
}

/** 起伏を書き直したい段階（型どおりから15以上動かした、中身のある段階） */
export function tensionShifts(p: Project, s: StructureKey): { key: string; label: string; up: boolean; level: number }[] {
  const t = tensionOf(p, s);
  const typ = TYPICAL_TENSION[s];
  return stagesOf(s)
    .map((st, i) => ({ key: st.key, label: st.label, up: t[i] > typ[i], level: t[i], diff: Math.abs(t[i] - typ[i]) }))
    .filter(x => x.diff >= 15 && isFilled(p, x.key))
    .map(({ key, label, up, level }) => ({ key, label, up, level }));
}

/**
 * 別の枠組みへ移すとき、移す先の各段階がどの段階から内容を受け取るか。
 * 物語の中の位置（0〜1）が重なる段階を対応させるので、どの段階も最低1つは受け取る。
 */
export function mapStages(src: readonly StageDef[], dst: readonly StageDef[]): StageDef[][] {
  const n = src.length;
  const m = dst.length;
  const eps = 1e-9;
  return dst.map((_, i) => src.filter((__, j) => j / n < (i + 1) / m - eps && (j + 1) / n > i / m + eps));
}

// ---------------------------------------------------------------------------
// プロンプト
// ---------------------------------------------------------------------------

const or = (v: string | undefined) => (v && v.trim() ? v.trim() : '未設定');

/** 作品の前提（物語の種と人物）を短くまとめる */
export function seedBlock(p: Project): string {
  const plot = p.plot ?? ({} as Project['plot']);
  const chars = (p.characters ?? []).slice(0, 12)
    .map(c => `- ${c.name || '名前なし'}${c.role ? `（${c.role}）` : ''}${c.personality ? `：${c.personality.slice(0, 60)}` : ''}`)
    .join('\n');
  return [
    `作品タイトル: ${or(p.title)}`,
    `ジャンル: ${or(p.mainGenre || p.genre)}`,
    `メインテーマ: ${or(plot.theme)}`,
    `舞台: ${or(plot.setting)}`,
    `物語の引き: ${or(plot.hook)}`,
    `主人公の目標: ${or(plot.protagonistGoal)}`,
    `主要な障害: ${or(plot.mainObstacle)}`,
    `結末: ${or(plot.ending)}`,
    chars ? `登場人物:\n${chars}` : '',
  ].filter(Boolean).join('\n');
}

export function boardText(p: Project, s: StructureKey): string {
  return stagesOf(s).map(st => `【${st.label}】${stageText(p, st.key).trim() || '（空）'}`).join('\n');
}

export type StageMode = 'write' | 'expand' | 'shorten' | 'alt' | 'fromEnding' | 'backward' | 'tension' | 'fix';

export interface StageExtra {
  /** tension: 上げるか下げるか、目標の高さ */
  up?: boolean;
  level?: number;
  /** fix: 一貫性の確認で出た指摘と提案 */
  issue?: string;
  suggestion?: string;
}

/** 1つの段階だけを書く・書き直すプロンプト。返事は {"text": "..."} */
export function buildStagePrompt(p: Project, s: StructureKey, key: string, mode: StageMode, extra: StageExtra = {}): string {
  const st = stagesOf(s);
  const i = st.findIndex(x => x.key === key);
  const stage = st[i];
  const hint = STAGE_HINTS[key];
  const current = stageText(p, key).trim();
  const next = st[i + 1];
  const task: Record<StageMode, string> = {
    write: `「${stage.label}」の段階はまだ空です。前後の段階とつながるように、この段階の内容を書いてください。`,
    expand: `「${stage.label}」の今の内容を活かしたまま、出来事や人物の動きを足して膨らませてください。`,
    shorten: `「${stage.label}」の今の内容を、要点を残して${STAGE_LIMIT}字以内に短くまとめ直してください。`,
    alt: `「${stage.label}」について、今の内容とは違う展開の別案を1つ書いてください。前後の段階とはつながるようにします。`,
    fromEnding: `「${stage.label}」は物語の最後の段階です。上の「結末」に確実にたどり着くように、この段階を書いてください。`,
    backward: next
      ? `結末から逆算して書いています。次の段階「${next.label}」へ自然につながるように、「${stage.label}」を書いてください。`
      : `結末から逆算して、「${stage.label}」を書いてください。`,
    tension: `作者は「${stage.label}」の緊張の高さを ${extra.level ?? 50}/100 にしたいと考えています（型どおりより${extra.up ? '高く' : '低く'}）。` +
      (extra.up ? '危機や対立、時間の制約、失うものを足して、緊張が高まるように書き直してください。' : '息をつく場面、人物の内面、関係の深まりを足して、緊張がゆるむように書き直してください。'),
    fix: `一貫性の確認で、「${stage.label}」について次の指摘がありました。\n指摘: ${extra.issue ?? ''}\n${extra.suggestion ? `提案: ${extra.suggestion}\n` : ''}この指摘が解消されるように「${stage.label}」を書き直してください。`,
  };
  return `あなたは物語のプロット設計を専門とする編集者です。${STRUCTURE_LABELS[s]}の構成のうち、1つの段階だけを書きます。

【作品の前提】
${seedBlock(p)}

【今の構成（${STRUCTURE_LABELS[s]}）】
${boardText(p, s)}

【書く段階】${stage.label}（${hint?.desc ?? ''}：${hint?.ph ?? ''}）
${current ? `【この段階の今の内容】\n${current}\n` : ''}
【依頼】
${task[mode]}
- ほかの段階の内容とは矛盾させない
- ${STAGE_LIMIT}字以内、です・ます調ではなく常体のあらすじ文で
- 前置きや説明は書かない

【出力形式】
次のJSONだけを出力してください：
{"text": "この段階の内容"}`;
}

/** {"text": "..."} を読む。JSONでなければ本文をそのまま使う */
export function parseStageText(raw: string): string {
  const t = (raw ?? '').trim();
  const m = t.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const o = JSON.parse(m[0]) as Record<string, unknown>;
      const v = o.text ?? Object.values(o).find(x => typeof x === 'string');
      if (typeof v === 'string' && v.trim()) return v.trim();
    } catch { /* 下へ */ }
  }
  return t.replace(/^```[a-z]*\n?|```$/g, '').trim();
}

/** 段階のラベルをJSONのキーにした出力形式 */
function jsonShape(stages: readonly StageDef[], what: string): string {
  return `{\n${stages.map(st => `  "${st.label}": "${st.label}の${what}"`).join(',\n')}\n}`;
}

/** 段階のラベルをキーにしたJSONを、段階キーの内容に直す（空のものは入れない） */
export function readStageFields(raw: string, stages: readonly StageDef[]): Record<string, string> {
  const m = (raw ?? '').match(/\{[\s\S]*\}/);
  if (!m) return {};
  let o: Record<string, unknown>;
  try { o = JSON.parse(m[0]) as Record<string, unknown>; } catch { return {}; }
  const out: Record<string, string> = {};
  const norm = (x: string) => x.replace(/[\s（）()・/]/g, '');
  for (const st of stages) {
    const hit = Object.entries(o).find(([k]) => k === st.label || k === st.key || norm(k).startsWith(norm(st.label)) || norm(st.label).startsWith(norm(k)));
    if (hit && typeof hit[1] === 'string' && hit[1].trim()) out[st.key] = hit[1].trim();
  }
  return out;
}

/** 全段階の構成案。reverse なら結末から逆算させる */
export function buildPlanPrompt(p: Project, s: StructureKey, reverse: boolean): string {
  const st = stagesOf(s);
  const ending = p.plot?.ending?.trim();
  return `あなたは物語のプロット設計を専門とする編集者です。${STRUCTURE_LABELS[s]}の構成案を作ってください。
内部で3つの展開案を比べ、面白さ・矛盾のなさ・テーマとの合い方で最良のものを選んでから、その1案だけを出力します。

【作品の前提】
${seedBlock(p)}

【今の構成（参考。空の段階もあります）】
${boardText(p, s)}

【段階】
${st.map(x => `- ${x.label}：${STAGE_HINTS[x.key]?.ph ?? ''}`).join('\n')}

【依頼】
${reverse && ending
    ? `結末「${ending}」を到達点として、そこから逆算して各段階を設計してください。最後の段階が結末に確実につながるようにします。`
    : '作品の前提を必ず反映し、段階どうしが自然につながる構成にしてください。'}
- 各段階 ${STAGE_LIMIT}字以内

【出力形式】
次のJSONだけを出力してください：
${jsonShape(st, '内容')}`;
}

/** 今の枠組みの内容を、別の枠組みへ移し替える案 */
export function buildMigrationPrompt(p: Project, from: StructureKey, to: StructureKey): string {
  const src = stagesOf(from);
  const dst = stagesOf(to);
  const map = mapStages(src, dst);
  return `あなたは物語のプロット設計を専門とする編集者です。${STRUCTURE_LABELS[from]}で書かれた構成を、${STRUCTURE_LABELS[to]}の構成に移し替えてください。

【作品の前提】
${seedBlock(p)}

【元の構成（${STRUCTURE_LABELS[from]}）】
${boardText(p, from)}

【移し替えの目安】
${dst.map((d, i) => `- ${d.label} ← ${map[i].map(x => x.label).join('・')}`).join('\n')}

【依頼】
- 元の出来事や設定はできるだけそのまま使い、新しい段階の役目に合わせて分けたりまとめたりする
- 元の構成で空だった部分は、前後から自然に補う
- 各段階 ${STAGE_LIMIT}字以内

【出力形式】
次のJSONだけを出力してください：
${jsonShape(dst, '内容')}`;
}

export interface StageIssue {
  /** 当てはまる段階のキー。全体への指摘なら null */
  key: string | null;
  issue: string;
  suggestion: string;
}

/** 段階ごとに指摘を返させる一貫性の確認 */
export function buildCheckPrompt(p: Project, s: StructureKey): string {
  return `あなたは物語の整合性を確かめる編集者です。次のプロット構成を読み、問題を指摘してください。

【作品の前提】
${seedBlock(p)}

【構成（${STRUCTURE_LABELS[s]}）】
${boardText(p, s)}

【見る観点】
1. 段階どうしの流れが自然か
2. 前提（テーマ・舞台・目標・障害・結末）と合っているか
3. 人物の行動と動機に無理がないか
4. 最後の段階が結末につながっているか

【出力形式】
問題がなければ "issues" は空の配列にします。次のJSONだけを出力してください：
{"issues": [{"stage": "段階の名前（全体なら空文字）", "issue": "問題点", "suggestion": "直し方の提案"}]}`;
}

export function parseCheck(raw: string, stages: readonly StageDef[]): StageIssue[] | null {
  const m = (raw ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o: { issues?: unknown };
  try { o = JSON.parse(m[0]) as { issues?: unknown }; } catch { return null; }
  if (!Array.isArray(o.issues)) return null;
  const norm = (x: string) => x.replace(/[\s（）()・/「」]/g, '');
  return o.issues.flatMap((it): StageIssue[] => {
    if (typeof it === 'string') return [{ key: null, issue: it, suggestion: '' }];
    if (!it || typeof it !== 'object') return [];
    const r = it as Record<string, unknown>;
    const issue = typeof r.issue === 'string' ? r.issue.trim() : '';
    if (!issue) return [];
    const name = typeof r.stage === 'string' ? norm(r.stage) : '';
    const st = name ? stages.find(x => norm(x.label) === name || norm(x.label).startsWith(name) || name.startsWith(norm(x.label)) || x.key === name) : undefined;
    return [{ key: st?.key ?? null, issue, suggestion: typeof r.suggestion === 'string' ? r.suggestion.trim() : '' }];
  });
}
