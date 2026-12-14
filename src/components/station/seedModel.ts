/**
 * 新UIの物語の種の駅：一文企画書のための純粋な関数。
 * 保存先は今までと同じ project.plot の6欄（theme / setting / hook / protagonistGoal / mainObstacle / ending）で、新しい欄は足さない。
 * 一文企画書は6欄から毎回組み立てて見せるだけで、保存しない。
 */
import type { Project } from '../../types/project/project';
import { parseJsonObject, parseJsonObjectArray } from '../../utils/jsonExtract';

export type SeedKey = 'theme' | 'setting' | 'hook' | 'protagonistGoal' | 'mainObstacle' | 'ending';

export interface SeedField {
  key: SeedKey;
  label: string;
  question: string;
  hint: string;
  /** 旧画面と同じ上限字数 */
  max: number;
  /** ここを変えたら見直す欄 */
  related: SeedKey[];
  color: string;
}

export const SEED_FIELDS: readonly SeedField[] = [
  { key: 'theme', label: 'テーマ', question: 'この物語は、何を描く？', hint: '一文で。「〜とは何か」「〜を取り戻す話」のように', max: 100, related: ['ending', 'protagonistGoal'], color: '#8b5cf6' },
  { key: 'setting', label: '舞台', question: 'どこで、いつの話？', hint: '場所・時代・その世界のきまりを一つ', max: 300, related: ['hook', 'mainObstacle'], color: '#0ea5e9' },
  { key: 'hook', label: '物語の引き', question: '最初の数ページで、読者をつかむものは？', hint: '「普通ではない出来事」か「謎」を一つ', max: 300, related: ['setting', 'protagonistGoal'], color: '#d97706' },
  { key: 'protagonistGoal', label: '主人公の目標', question: '主人公は、何を求めて動く？', hint: '達成したか分かる形で（〜を届ける、〜に勝つ）', max: 100, related: ['mainObstacle', 'ending'], color: '#059669' },
  { key: 'mainObstacle', label: '主要な障害', question: '何が、それを阻む？', hint: '目標と正面からぶつかるものほど強い', max: 100, related: ['protagonistGoal', 'setting'], color: '#dc2626' },
  { key: 'ending', label: '結末', question: '最後に、どうなる？', hint: '目標の結果と、主人公の変化の両方', max: 200, related: ['theme', 'protagonistGoal'], color: '#db2777' },
];

export const SEED_KEYS: readonly SeedKey[] = SEED_FIELDS.map(f => f.key);

export const fieldOf = (k: SeedKey): SeedField => SEED_FIELDS.find(f => f.key === k)!;
export const isSeedKey = (k: unknown): k is SeedKey => typeof k === 'string' && (SEED_KEYS as readonly string[]).includes(k);

/** ほかの作品の例（押すと案として出る。AIは使わない） */
export const SAMPLES: Record<SeedKey, string[]> = {
  theme: ['失くしたものは、届け直せる', '嘘をつけない少女が、初めて嘘を選ぶまで', '家族とは血ではなく、帰る場所のこと'],
  setting: ['毎晩、星が一つずつ消えていく港町。手紙は星明かりでしか届かない', '雪に閉ざされた山の分校。春まで外に出られない', '人の記憶が売り買いされる近未来の東京'],
  hook: ['届け先のない手紙が、毎朝一通ずつ郵便受けに入っている', '主人公の名前だけが、町の誰の記憶からも消えている', '死んだはずの姉から、留守電が入る'],
  protagonistGoal: ['行方不明の父に、母の手紙を届ける', '大会で、かつての相棒に勝つ', '春までに、分校が閉じられる理由を突き止める'],
  mainObstacle: ['手紙に触れるたび、自分の記憶が一つずつ消える', '郵便局長が、父の行き先を知りながら隠している', '相棒は、自分を裏切った理由を決して話さない'],
  ending: ['父には会えないが、手紙は星になって届く。主人公は自分で書く側になる', '勝てなかったが、相棒の理由を知り、また組むことを選ぶ', '分校は閉じるが、子どもたちは町に残る道を見つける'],
};

type PlotLike = Partial<Record<SeedKey, string | undefined>> | undefined | null;

export const seedValue = (plot: PlotLike, k: SeedKey): string => (plot?.[k] ?? '').toString();
export const isFilled = (plot: PlotLike, k: SeedKey): boolean => !!seedValue(plot, k).trim();
export const filledCount = (plot: PlotLike): number => SEED_KEYS.filter(k => isFilled(plot, k)).length;

/** 一文企画書に差し込むための短縮（文末の句点を落とし、長ければ…） */
export function clip(s: string, n: number): string {
  const t = (s ?? '').trim().replace(/\s+/g, ' ').replace(/[。．.]+$/, '');
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

export type LoglinePart = { kind: 'text'; text: string } | { kind: 'slot'; key: SeedKey; text: string; empty: boolean };

const CLIP: Record<SeedKey, number> = { setting: 34, protagonistGoal: 40, mainObstacle: 40, hook: 40, ending: 44, theme: 30 };

/**
 * 6欄から一文企画書を組み立てる。
 * 「{舞台}で、主人公は{目標}ために動く。だが、{障害}が立ちはだかる。始まりは、{引き}。{結末}——{テーマ}物語。」
 */
export function loglineParts(plot: PlotLike): LoglinePart[] {
  const slot = (key: SeedKey): LoglinePart => {
    const v = seedValue(plot, key);
    return { kind: 'slot', key, text: clip(v, CLIP[key]), empty: !v.trim() };
  };
  const t = (text: string): LoglinePart => ({ kind: 'text', text });
  const end = (k: SeedKey) => clip(seedValue(plot, k), 200);
  const goal = end('protagonistGoal');
  const obstacle = end('mainObstacle');
  const theme = end('theme');
  // 欄の終わり方に合わせて、つなぎの言葉を少し変える（「〜こと」→「のために」、「〜しかない」→「という壁が」）
  const afterGoal = /こと$/.test(goal) ? 'のために動く。だが、' : 'ために動く。だが、';
  const afterObstacle = /[いだるたすくうつぬむぶぐ]$/.test(obstacle) ? 'という壁が立ちはだかる。始まりは、' : 'が立ちはだかる。始まりは、';
  const afterTheme = /[か？?]$/.test(theme) ? 'を問う物語。' : '物語。';
  return [
    slot('setting'), t('で、主人公は'), slot('protagonistGoal'), t(afterGoal), slot('mainObstacle'), t(afterObstacle),
    slot('hook'), t('。'), slot('ending'), t('——'), slot('theme'), t(afterTheme),
  ];
}

/** 文字だけの一文企画書（空き欄は［テーマ］のように見せる） */
export function loglineText(plot: PlotLike): string {
  return loglineParts(plot).map(p => (p.kind === 'text' ? p.text : p.empty ? `［${fieldOf(p.key).label}］` : p.text)).join('');
}

const or = (s?: string) => (s && s.trim() ? s.trim() : '未設定');

/** AIに渡す作品の前提と、今の6欄 */
export function seedContext(p: Project): string {
  const chars = (p.characters ?? []).slice(0, 8)
    .map(c => `- ${c.name || '名前なし'}${c.role ? `（${c.role}）` : ''}`)
    .join('\n');
  return [
    `作品タイトル: ${or(p.title)}`,
    `ジャンル: ${or(p.mainGenre || p.genre)}${p.subGenre ? ` / ${p.subGenre}` : ''}`,
    `読者: ${or(p.targetReader)}`,
    p.description?.trim() ? `作品の紹介文: ${p.description.trim().slice(0, 300)}` : '',
    chars ? `登場人物:\n${chars}` : '',
    '',
    '【今の物語の種】',
    ...SEED_FIELDS.map(f => `${f.label}: ${or(seedValue(p.plot, f.key))}`),
  ].filter(s => s !== '').join('\n');
}

export interface SeedAlt {
  dir: string;
  text: string;
}

/** 1欄の案を3つ、違う方向で */
export function buildAltsPrompt(p: Project, key: SeedKey): string {
  const f = fieldOf(key);
  const cur = seedValue(p.plot, key).trim();
  return `あなたは物語の企画を手伝う編集者です。物語の種の「${f.label}」（${f.question}）の案を3つ、違う方向で考えてください。

${seedContext(p)}

【依頼】
- ${cur ? `今の「${f.label}」とは違う方向にする（今の案を言い換えただけにしない）` : 'ほかの欄（決まっていれば）と矛盾しない'}
- 3つの方向は、はっきり違うものにする（例：静かに／強く／意外に、内から／外から／時間 など）
- 各案は${f.max}文字以内の日本語。手がかり：${f.hint}
- "dir" は方向の名前（2〜6文字）

【出力形式】
次のJSONだけを出力してください：
{"items": [{"dir": "方向", "text": "案"}, {"dir": "方向", "text": "案"}, {"dir": "方向", "text": "案"}]}`;
}

export function parseAlts(raw: string): SeedAlt[] | null {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const o = parseJsonObject<{ items?: unknown }>(raw);
  const arr = Array.isArray(o?.items) ? (o!.items as Record<string, unknown>[]) : parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const out = arr.filter(x => x && typeof x === 'object')
    .map(x => ({ dir: s(x.dir ?? x.direction) || 'AIの案', text: s(x.text ?? x.content) }))
    .filter(x => x.text);
  return out.length ? out.slice(0, 3) : null;
}

export type OneMode = 'fit' | 'shorten' | 'strengthen';

export const ONE_LABEL: Record<OneMode, string> = {
  fit: 'ほかの欄に合わせた案',
  shorten: '縮めた案',
  strengthen: '種の強さから',
};

/** 1欄を直す案を1つ（ほかの欄に合わせる・上限字数に縮める・診断の弱い所を強める） */
export function buildOnePrompt(p: Project, key: SeedKey, mode: OneMode, note?: string): string {
  const f = fieldOf(key);
  const cur = seedValue(p.plot, key).trim();
  const task = mode === 'shorten'
    ? `今の「${f.label}」を、意味を落とさずに${f.max}文字以内に縮めてください。`
    : mode === 'fit'
      ? `今の「${f.label}」を、ほかの欄（とくに${f.related.map(r => `「${fieldOf(r).label}」`).join('と')}）と食い違わず、互いを強め合うように直してください。${cur ? '' : '（今は空きなので、ほかの欄から新しく考えてください）'}`
      : `「${f.label}」を強める案を1つ考えてください。${note ? `編集者の見立て：${note}` : ''}`;
  return `あなたは物語の企画を手伝う編集者です。${task}

${seedContext(p)}

【依頼】
- ${f.max}文字以内の日本語
- 決まっているほかの欄を否定しない
- 手がかり：${f.hint}

【出力形式】
次のJSONだけを出力してください：
{"text": "案"}`;
}

/** {"text": ...} を読む。JSONでなければ、そのまま1つの案として受け取る */
export function parseOne(raw: string): string | null {
  const o = parseJsonObject<{ text?: unknown }>(raw);
  if (o && typeof o.text === 'string' && o.text.trim()) return o.text.trim();
  if (o) return null;
  const t = (raw ?? '').trim().replace(/^```[a-z]*\s*|```$/g, '').trim();
  if (!t || /^[[{]/.test(t)) return null;
  return t.replace(/^[「『"]|[」』"]$/g, '').trim() || null;
}

// ---------------------------------------------------------------------------
// 種の強さ（5つの見方。1回の呼び出し）
// ---------------------------------------------------------------------------

export const DIAG_AXES: readonly { key: string; label: string; ask: string; field: SeedKey }[] = [
  { key: 'concrete', label: '具体性', ask: '舞台や出来事が、絵として浮かぶか', field: 'setting' },
  { key: 'conflict', label: '葛藤', ask: '障害が、目標と正面からぶつかっているか', field: 'mainObstacle' },
  { key: 'surprise', label: '意外性', ask: '引きや設定に、ありきたりでない所があるか', field: 'hook' },
  { key: 'coherence', label: '一貫性', ask: 'テーマ・目標・結末が一本につながっているか', field: 'theme' },
  { key: 'payoff', label: '結末の手応え', ask: '結末が、目標の結果と主人公の変化を示しているか', field: 'ending' },
];

export interface DiagRow {
  key: string;
  label: string;
  /** 1〜5 */
  score: number;
  comment: string;
  /** 直すとよい欄 */
  field: SeedKey;
}

export function buildDiagPrompt(p: Project): string {
  return `あなたは物語の企画を読む編集者です。次の「物語の種」を5つの見方で診て、直す順番の目安をください。点数は甘くしすぎないでください。

${seedContext(p)}

【見方】
${DIAG_AXES.map(a => `- ${a.label}（${a.key}）：${a.ask}`).join('\n')}

【依頼】
- 各見方に 1〜5 の点（5が強い）と、理由を40文字以内で
- "field" は、その見方を強めるために直すとよい欄（${SEED_FIELDS.map(f => `${f.key}=${f.label}`).join('、')}）
- 空いている欄があれば、そのことを理由に書く

【出力形式】
次のJSONだけを出力してください：
{"axes": [${DIAG_AXES.map(a => `{"axis": "${a.key}", "score": 3, "comment": "理由", "field": "${a.field}"}`).join(', ')}]}`;
}

export function parseDiag(raw: string): DiagRow[] | null {
  const o = parseJsonObject<{ axes?: unknown }>(raw);
  const arr = Array.isArray(o?.axes) ? (o!.axes as Record<string, unknown>[]) : parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const rows: DiagRow[] = [];
  for (const a of DIAG_AXES) {
    const hit = arr.find(x => x && (x.axis === a.key || x.axis === a.label || x.key === a.key || x.label === a.label));
    if (!hit) continue;
    const n = Math.round(Number(hit.score));
    const field = isSeedKey(hit.field) ? hit.field : a.field;
    rows.push({ key: a.key, label: a.label, score: Number.isFinite(n) ? Math.min(5, Math.max(1, n)) : 3, comment: typeof hit.comment === 'string' ? hit.comment.trim() : '', field });
  }
  return rows.length >= 3 ? rows : null;
}

export function weakest(rows: DiagRow[]): DiagRow | undefined {
  return [...rows].sort((a, b) => a.score - b.score)[0];
}

// ---------------------------------------------------------------------------
// 企画を3案まるごと
// ---------------------------------------------------------------------------

export type SeedPlan = { name: string } & Record<SeedKey, string>;

export function buildSeedsPrompt(p: Project): string {
  return `あなたは物語の企画を手伝う編集者です。今の「物語の種」から、違う方向に育てた企画を3案、6つの欄そろえて考えてください。

${seedContext(p)}

【依頼】
- 1案目は今の種をいちばん生かして深める。2案目と3案目は、方向をはっきり変える（謎を前に出す、時間に追われる、など）
- 決まっている欄は、生かせるなら生かしてよい
- 字数：${SEED_FIELDS.map(f => `${f.key} ${f.max}字以内`).join('、')}
- "name" は案の方向の名前（10文字以内）

【出力形式】
次のJSONだけを出力してください：
[{"name": "方向の名前", ${SEED_FIELDS.map(f => `"${f.key}": "${f.label}"`).join(', ')}}]`;
}

export function parseSeeds(raw: string): SeedPlan[] | null {
  const o = parseJsonObject<{ seeds?: unknown; plans?: unknown }>(raw);
  const inner = Array.isArray(o?.seeds) ? o!.seeds : Array.isArray(o?.plans) ? o!.plans : null;
  const arr = (inner as Record<string, unknown>[] | null) ?? parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const out = arr.filter(x => x && typeof x === 'object').map((x, i) => {
    const plan = { name: s(x.name) || `案${i + 1}` } as SeedPlan;
    for (const k of SEED_KEYS) plan[k] = s(x[k]);
    return plan;
  }).filter(plan => SEED_KEYS.filter(k => plan[k]).length >= 4);
  return out.length ? out.slice(0, 3) : null;
}

// ---------------------------------------------------------------------------
// 一文企画書をAIで磨く（作品の紹介文の下書き）
// ---------------------------------------------------------------------------

export function buildPolishPrompt(p: Project): string {
  return `あなたは物語の企画を手伝う編集者です。次の「物語の種」を、読んだ人が続きを読みたくなる一文企画書（ログライン）に磨いてください。

${seedContext(p)}

【組み立てた一文（下書き）】
${loglineText(p.plot)}

【依頼】
- 120文字前後、多くても2文。主人公・目標・障害が分かり、引きの謎が残るように
- 結末そのものは明かさない。テーマは言い切らず、問いかけや余韻で示してよい
- 欄に書かれていないことを付け足しすぎない

【出力形式】
次のJSONだけを出力してください：
{"text": "一文企画書"}`;
}
