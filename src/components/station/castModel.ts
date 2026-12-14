/**
 * 新UIのキャラクターの駅（キャスト表）の計算とプロンプト。画面から切り離して、テストできるようにしている。
 *
 * - 列（主人公／味方・導き手／対立／脇役）は Character.castGroup。なければ「役割」の文字から推定する
 * - 役まわり（導き手・ライバル・相棒）は保存しない。役割の文字と関係から、空いているかを毎回見る
 * - 関係は今までどおり CharacterRelationship の向きつきの記録。A→B と B→A が両方あって種類が違えば
 *   「すれ違い」（A からは友人、B からは敵対）。片方だけなら、お互い同じ関係として扱う
 */
import type { Character, CharacterRelationship, CastGroup } from '../../types/project/character';
import type { Project } from '../../types/project/project';
import { parseJsonObject, parseJsonObjectArray } from '../../utils/jsonExtract';
import { generateUUID } from '../../utils/securityUtils';
import { seedBlock } from './plotBoardModel';
import { resolveCast } from './chapterBoardModel';

export type { CastGroup };

// ---------------------------------------------------------------------------
// 列
// ---------------------------------------------------------------------------

export const GROUPS: { key: CastGroup; label: string; desc: string; color: string }[] = [
  { key: 'lead', label: '主人公', desc: '物語を動かす人', color: '#e0467c' },
  { key: 'ally', label: '味方・導き手', desc: '支え、導く人', color: '#2f8fd8' },
  { key: 'opp', label: '対立', desc: '立ちはだかる人', color: '#d9831f' },
  { key: 'side', label: '脇役', desc: '世界を厚くする人', color: '#13a3a3' },
];

export const groupLabel = (g: CastGroup) => GROUPS.find(x => x.key === g)?.label ?? g;

/** 役割の文字から列を推定する */
export function guessGroup(role: string | undefined): CastGroup {
  const r = role ?? '';
  // 「主人公の相棒」「主人公を導く」のように、主人公との関わりを言っているだけのものは主人公にしない
  const self = r.replace(/(主人公|主役)(の|を|と|に|へ|から|が)/g, '');
  if (/主人公|主役|ヒロイン/.test(self)) return 'lead';
  if (/敵|対立|悪役|ライバル|黒幕|宿敵|ボス/.test(r)) return 'opp';
  if (/師|導|味方|相棒|仲間|親友|友人|助手|協力|守護/.test(r)) return 'ally';
  return 'side';
}

export const groupOf = (c: Character): CastGroup => c.castGroup ?? guessGroup(c.role);
export const isGuessedGroup = (c: Character) => !c.castGroup;

// ---------------------------------------------------------------------------
// 埋まっている欄・登場する章
// ---------------------------------------------------------------------------

export type CastField = 'appearance' | 'personality' | 'background' | 'speechStyle';
export const FIELDS: { key: CastField; label: string }[] = [
  { key: 'appearance', label: '外見' },
  { key: 'personality', label: '性格' },
  { key: 'background', label: '背景' },
  { key: 'speechStyle', label: '口調' },
];

export const filledFields = (c: Character) => FIELDS.filter(f => (c[f.key] ?? '').trim()).length;

/** 口調の見本として見せる1行（口調の欄の、かぎかっこの台詞を優先） */
export function voiceLine(c: Character): string {
  const s = (c.speechStyle ?? '').trim();
  if (!s) return '';
  // 「わたし」のような一人称より、台詞らしい一番長いかぎかっこを選ぶ
  const q = (s.match(/「[^」]{1,60}」/g) ?? []).sort((x, y) => y.length - x.length)[0];
  if (q) return q;
  const first = s.split(/\n/)[0];
  return first.length > 48 ? `${first.slice(0, 48)}…` : first;
}

/** その人が出てくる章の数（章の登場人物に ID か名前で入っているもの） */
export function chapterCount(p: Project, id: string): number {
  return (p.chapters ?? []).filter(ch => resolveCast(p, ch.characters).some(e => e.character?.id === id)).length;
}

// ---------------------------------------------------------------------------
// 役まわり（空いていれば点線のカードで知らせる）
// ---------------------------------------------------------------------------

export type SlotKey = 'mentor' | 'rival' | 'buddy';
export const SLOTS: { key: SlotKey; label: string; group: CastGroup; role: RegExp; rel: CharacterRelationship['type'][]; hint: string }[] = [
  { key: 'mentor', label: '導き手', group: 'ally', role: /師|導|恩師|先生|老/, rel: ['mentor'], hint: '主人公に道を示す人がいません' },
  { key: 'rival', label: 'ライバル', group: 'opp', role: /ライバル|好敵手|宿敵/, rel: ['rival'], hint: '主人公と競い合う人がいません' },
  { key: 'buddy', label: '相棒', group: 'ally', role: /相棒|親友|幼なじみ|幼馴染|パートナー|助手/, rel: ['friend'], hint: '旅や日々に付き添う相棒がいません' },
];

export function leadOf(p: Project): Character | undefined {
  return p.characters.find(c => groupOf(c) === 'lead') ?? p.characters[0];
}

/** まだ誰も受け持っていない役まわり。人物が1人もいなければ出さない */
export function openSlots(p: Project): typeof SLOTS {
  if (!p.characters.length) return [];
  const lead = leadOf(p);
  const rels = p.relationships ?? [];
  return SLOTS.filter(s => {
    if (p.characters.some(c => s.role.test(c.role ?? ''))) return false;
    if (lead && rels.some(r => s.rel.includes(r.type) && (r.from === lead.id || r.to === lead.id))) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// 関係（2人ごとにまとめる）
// ---------------------------------------------------------------------------

export type RelType = CharacterRelationship['type'];
export const REL_TYPES: { key: RelType; label: string; color: string }[] = [
  { key: 'friend', label: '友人', color: '#2e9e5b' },
  { key: 'enemy', label: '敵対', color: '#e0452b' },
  { key: 'family', label: '家族', color: '#d9831f' },
  { key: 'romantic', label: '恋愛', color: '#e0467c' },
  { key: 'mentor', label: '師弟', color: '#5b6ee1' },
  { key: 'rival', label: 'ライバル', color: '#8b5cf6' },
  { key: 'other', label: 'その他', color: '#8892a2' },
];
export const relInfo = (t: string) => REL_TYPES.find(x => x.key === t) ?? REL_TYPES[REL_TYPES.length - 1];

/** 2人の間の関係。a→b を向きの基準にする */
export interface RelPair {
  a: string;
  b: string;
  /** a→b の記録（a から見た b） */
  ab?: CharacterRelationship;
  /** b→a の記録（b から見た a） */
  ba?: CharacterRelationship;
  /** a から見た関係 */
  typeA: RelType;
  /** b から見た関係（記録が片方だけなら typeA と同じ） */
  typeB: RelType;
  /** a が b を呼ぶ名前 */
  callA: string;
  /** b が a を呼ぶ名前 */
  callB: string;
}

export const isSplit = (p: RelPair) => p.typeA !== p.typeB;

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

/** 関係の記録を2人ごとにまとめる。人物のいない記録は外す */
export function relPairs(p: Pick<Project, 'characters' | 'relationships'>): RelPair[] {
  const ids = new Set(p.characters.map(c => c.id));
  const map = new Map<string, RelPair>();
  for (const r of p.relationships ?? []) {
    if (!ids.has(r.from) || !ids.has(r.to) || r.from === r.to) continue;
    const k = pairKey(r.from, r.to);
    let pair = map.get(k);
    if (!pair) {
      pair = { a: r.from, b: r.to, typeA: r.type, typeB: r.type, callA: '', callB: '' };
      map.set(k, pair);
    }
    if (r.from === pair.a) { if (!pair.ab) pair.ab = r; } else if (!pair.ba) pair.ba = r;
  }
  for (const pair of map.values()) {
    const { ab, ba } = pair;
    pair.typeA = (ab ?? ba)!.type;
    pair.typeB = (ba ?? ab)!.type;
    pair.callA = ab?.fromCallsTo || ba?.toCallsFrom || '';
    pair.callB = ab?.toCallsFrom || ba?.fromCallsTo || '';
  }
  return [...map.values()];
}

export function findPair(pairs: readonly RelPair[], x: string, y: string): RelPair | undefined {
  return pairs.find(p => (p.a === x && p.b === y) || (p.a === y && p.b === x));
}

/** x から見た関係と、x が相手を呼ぶ名前 */
export function viewFrom(pair: RelPair, x: string): { other: string; type: RelType; theirs: RelType; call: string; called: string } {
  return x === pair.a
    ? { other: pair.b, type: pair.typeA, theirs: pair.typeB, call: pair.callA, called: pair.callB }
    : { other: pair.a, type: pair.typeB, theirs: pair.typeA, call: pair.callB, called: pair.callA };
}

export const relCount = (pairs: readonly RelPair[], id: string) => pairs.filter(p => p.a === id || p.b === id).length;

export interface LinkInput {
  /** 線を引き始めた人 */
  from: string;
  to: string;
  /** from から見た関係 */
  type: RelType;
  /** to から見た関係。null か type と同じなら「お互い同じ」 */
  reverse: RelType | null;
  /** from が to を呼ぶ名前 */
  fromCallsTo: string;
  /** to が from を呼ぶ名前 */
  toCallsFrom: string;
  description?: string;
}

/**
 * 2人の関係を書き込む。今ある記録の強さ・説明・メモは残す。
 * - お互い同じ：記録はあるものを使い（なければ1本作る）、どれも同じ種類にする
 * - すれ違い：from→to と to→from の2本にそろえ、それぞれの種類にする
 * 呼び方は、2人の間のどの記録でも食い違わないようにそろえる。
 */
export function applyLink(list: readonly CharacterRelationship[], input: LinkInput): CharacterRelationship[] {
  const { from, to, type } = input;
  const reverse = input.reverse && input.reverse !== type ? input.reverse : null;
  const fwd = list.find(r => r.from === from && r.to === to);
  const back = list.find(r => r.from === to && r.to === from);
  const base = fwd ?? back;
  const strength = base?.strength ?? 3;
  const make = (f: string, t: string, ty: RelType): CharacterRelationship => ({
    id: generateUUID(), from: f, to: t, type: ty, strength,
    ...(input.description ? { description: input.description } : {}),
  });
  let out = [...list];
  if (reverse) {
    if (!fwd) out.push(make(from, to, type));
    if (!back) out.push(make(to, from, reverse));
  } else if (!base) {
    out.push(make(from, to, type));
  }
  out = out.map(r => {
    if (r.from === from && r.to === to) {
      return { ...r, type, fromCallsTo: input.fromCallsTo || undefined, toCallsFrom: input.toCallsFrom || undefined };
    }
    if (r.from === to && r.to === from) {
      return { ...r, type: reverse ?? type, fromCallsTo: input.toCallsFrom || undefined, toCallsFrom: input.fromCallsTo || undefined };
    }
    return r;
  });
  return out;
}

/** 2人の間の記録をすべて消す */
export function removePair(list: readonly CharacterRelationship[], x: string, y: string): CharacterRelationship[] {
  return list.filter(r => !((r.from === x && r.to === y) || (r.from === y && r.to === x)));
}

// ---------------------------------------------------------------------------
// プロンプト
// ---------------------------------------------------------------------------

const castBlock = (p: Project) =>
  p.characters.length
    ? p.characters.map(c => `- ${c.name || '名前なし'}（${groupLabel(groupOf(c))}${c.role ? `・${c.role}` : ''}）${c.personality ? `：${c.personality.slice(0, 60)}` : ''}`).join('\n')
    : '（まだいません）';

export interface CandidateChar {
  name: string;
  role: string;
  appearance: string;
  personality: string;
  background: string;
  speechStyle: string;
  reason: string;
  /** まとめて作ったときの列（なければ置く列を呼び出し側が決める） */
  group?: CastGroup;
}

/** 空いている役まわり（または列）に合う人物の候補を3人 */
export function buildCandidatePrompt(p: Project, want: { slot?: SlotKey; group?: CastGroup }): string {
  const slot = want.slot ? SLOTS.find(s => s.key === want.slot) : undefined;
  const lead = leadOf(p);
  const what = slot
    ? `「${slot.label}」の役まわり（${lead?.name ? `主人公${lead.name}にとっての` : ''}${slot.label}）`
    : `「${groupLabel(want.group ?? 'side')}」の列に入る人物`;
  return `あなたはキャラクター造形を専門とする小説の編集者です。この物語に、${what}の候補を3人、違う方向で考えてください。

【作品の前提】
${seedBlock(p)}

【いまの登場人物】
${castBlock(p)}

【依頼】
- いまの登場人物と名前・役割・口調が重ならないこと
- 3人はそれぞれ違う方向（年齢・立場・主人公との距離など）にする
- "speechStyle" には、その人らしい台詞を「」で1つ入れる

【出力形式】
次のJSONだけを出力してください：
[{"name": "名前", "role": "物語上の役割（短く）", "appearance": "外見（1〜2文）", "personality": "性格（1〜2文）", "background": "背景（1〜2文）", "speechStyle": "口調の特徴と「台詞」", "reason": "この物語に入れる理由（1文）"}]`;
}

export function parseCandidates(raw: string): CandidateChar[] | null {
  const arr = parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const out = arr.map(o => ({
    name: s(o.name), role: s(o.role), appearance: s(o.appearance), personality: s(o.personality),
    background: s(o.background), speechStyle: s(o.speechStyle ?? o.speech), reason: s(o.reason),
  })).filter(c => c.name);
  return out.length ? out.slice(0, 5) : null;
}

/** 1人の欄を補う案（外見・性格・背景・口調）。画像があれば外見は画像を見て書く */
export function buildFieldsPrompt(p: Project, c: Character, fields: readonly CastField[], withImage: boolean): string {
  const names = fields.map(f => FIELDS.find(x => x.key === f)?.label).join('・');
  return `あなたはキャラクター設定を専門とする小説の編集者です。次の人物の「${names}」を考えてください。

【作品の前提】
${seedBlock(p)}

【この人物】
名前: ${c.name || '名前なし'}
役割: ${c.role || '未設定'}
外見: ${c.appearance?.trim() || '未設定'}
性格: ${c.personality?.trim() || '未設定'}
背景: ${c.background?.trim() || '未設定'}
口調: ${c.speechStyle?.trim() || '未設定'}
${withImage ? `
【画像】
この人物の画像を添えています。外見（髪・目・体つき・服装・雰囲気）は画像から読み取れることを優先して書いてください。いまの外見の設定と食い違う所があれば、画像に合わせてください。
` : ''}
【依頼】
- 作品の前提と、いま決まっている欄に合わせる。決まっている内容を否定しない
- それぞれ2〜3文。口調は一人称・語尾・話し方の癖と、その人らしい「台詞」を1つ

【出力形式】
次のJSONだけを出力してください（頼んだ欄だけ）：
{${fields.map(f => `"${f}": "${FIELDS.find(x => x.key === f)?.label}"`).join(', ')}}`;
}

export function parseFields(raw: string, fields: readonly CastField[]): Partial<Record<CastField, string>> | null {
  const o = parseJsonObject<Record<string, unknown>>(raw);
  if (!o) return null;
  const out: Partial<Record<CastField, string>> = {};
  for (const f of fields) {
    const v = o[f] ?? (f === 'speechStyle' ? o.speech : undefined);
    if (typeof v === 'string' && v.trim()) out[f] = v.trim();
  }
  return Object.keys(out).length ? out : null;
}

/** 声の聞き比べ：同じ問いに、全員が1行ずつ答える（1回の呼び出し） */
export function buildVoicePrompt(p: Project, question: string): string {
  const people = p.characters.map(c => `- ${c.name || '名前なし'}（${c.role || '役割未設定'}）性格: ${c.personality?.slice(0, 60) || '未設定'}／口調: ${c.speechStyle?.slice(0, 80) || '未設定'}`).join('\n');
  return `あなたは小説の台詞を書く編集者です。次の登場人物が、同じ問いかけにそれぞれ1行で答えます。声（口調・語彙・リズム）の違いがはっきり分かるように書いてください。

【作品の前提】
${seedBlock(p)}

【登場人物】
${people}

【問いかけ】
${question}

【依頼】
- 1人1行。かぎかっこの台詞だけ
- "note" には、声が誰かと似ていて区別しにくい場合だけ、その指摘を1文で（似ていなければ空文字）

【出力形式】
次のJSONだけを出力してください：
{"answers": [{"name": "人物名", "line": "「台詞」", "note": ""}]}`;
}

export interface VoiceAnswer { id: string; line: string; note: string }

export function parseVoice(raw: string, chars: readonly Character[]): VoiceAnswer[] | null {
  const o = parseJsonObject<{ answers?: unknown }>(raw);
  if (!o || !Array.isArray(o.answers)) return null;
  const out: VoiceAnswer[] = [];
  for (const it of o.answers) {
    if (!it || typeof it !== 'object') continue;
    const r = it as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const c = chars.find(x => x.name === name) ?? chars.find(x => x.name && name && (x.name.includes(name) || name.includes(x.name)));
    if (!c || out.some(a => a.id === c.id)) continue;
    out.push({ id: c.id, line: typeof r.line === 'string' ? r.line.trim() : '', note: typeof r.note === 'string' ? r.note.trim() : '' });
  }
  return out.length ? out : null;
}

/** 関係のまだない人について、関係の案（1回の呼び出し） */
export function buildRelPrompt(p: Project, lonely: readonly Character[]): string {
  const pairs = relPairs(p);
  const known = pairs.map(x => {
    const a = p.characters.find(c => c.id === x.a)?.name;
    const b = p.characters.find(c => c.id === x.b)?.name;
    return `- ${a}→${b}: ${relInfo(x.typeA).label}${isSplit(x) ? `／${b}→${a}: ${relInfo(x.typeB).label}` : ''}`;
  }).join('\n');
  return `あなたは小説の人物関係を設計する編集者です。まだ誰とも関係の決まっていない人物について、ほかの人物との関係を考えてください。

【作品の前提】
${seedBlock(p)}

【登場人物】
${castBlock(p)}

【決まっている関係】
${known || '（まだありません）'}

【関係を考えてほしい人物】
${lonely.map(c => `- ${c.name}`).join('\n')}

【依頼】
- 1人につき1〜2本。"type" は from から見た to の関係で、friend / enemy / family / romantic / mentor / rival / other のどれか
- 相手からの見え方が違う（すれ違っている）ときだけ "reverseType" に to から見た関係を入れる。同じなら省く
- 呼び方（fromCallsTo: from が to を呼ぶ名前、toCallsFrom: to が from を呼ぶ名前）と、関係の説明を1文で

【出力形式】
次のJSONだけを出力してください：
[{"from": "人物名", "to": "人物名", "type": "friend", "reverseType": "enemy", "fromCallsTo": "", "toCallsFrom": "", "description": ""}]`;
}

export interface RelProposal extends LinkInput { why: string }

export function parseRelProposals(raw: string, chars: readonly Character[]): RelProposal[] | null {
  const arr = parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const types = REL_TYPES.map(t => t.key) as string[];
  const byName = (n: unknown) => (typeof n === 'string' ? chars.find(c => c.name === n.trim()) : undefined);
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const out: RelProposal[] = [];
  for (const o of arr) {
    const a = byName(o.from);
    const b = byName(o.to);
    if (!a || !b || a.id === b.id) continue;
    const type = (types.includes(s(o.type)) ? s(o.type) : 'other') as RelType;
    const rev = types.includes(s(o.reverseType)) ? (s(o.reverseType) as RelType) : null;
    out.push({ from: a.id, to: b.id, type, reverse: rev && rev !== type ? rev : null, fromCallsTo: s(o.fromCallsTo), toCallsFrom: s(o.toCallsFrom), description: s(o.description) || undefined, why: s(o.description) });
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------------------
// 相関図の並び順（線の交差が少なく、つながる人が近くなるように）
// ---------------------------------------------------------------------------

/** 円の上に並べたとき、線どうしが交差する数 */
export function countCrossings(order: readonly string[], links: readonly (readonly [string, string])[]): number {
  const at = new Map(order.map((id, i) => [id, i]));
  const L = links.map(([x, y]) => [at.get(x), at.get(y)]).filter((l): l is [number, number] => l[0] !== undefined && l[1] !== undefined && l[0] !== l[1]).map(([x, y]) => (x < y ? [x, y] : [y, x]));
  let n = 0;
  for (let i = 0; i < L.length; i++) {
    for (let j = i + 1; j < L.length; j++) {
      const [a, b] = L[i];
      const [c, d] = L[j];
      if (a === c || a === d || b === c || b === d) continue;
      if ((a < c && c < b) !== (a < d && d < b)) n++;
    }
  }
  return n;
}

/**
 * 円の上の並び順を決める。つながりの多い人から順に、すでに置いた人とよくつながる人を隣へ置き、
 * そのあと2人ずつ入れ替えて「交差の数」と「つながる人どうしの離れ具合」が減る限り直す。
 * first（主人公など）はいつも先頭（いちばん上）に置く。
 */
export function circleOrder(ids: readonly string[], links: readonly (readonly [string, string])[], first?: string): string[] {
  if (ids.length <= 3) return [...ids];
  const deg = new Map(ids.map(id => [id, 0]));
  const w = new Map<string, number>();
  const key = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);
  for (const [x, y] of links) {
    if (!deg.has(x) || !deg.has(y) || x === y) continue;
    deg.set(x, deg.get(x)! + 1);
    deg.set(y, deg.get(y)! + 1);
    w.set(key(x, y), (w.get(key(x, y)) ?? 0) + 1);
  }
  const start = first && deg.has(first) ? first : [...ids].sort((a, b) => deg.get(b)! - deg.get(a)!)[0];
  const order = [start];
  const left = new Set(ids.filter(id => id !== start));
  while (left.size) {
    const last = order[order.length - 1];
    let best = '';
    let score = -1;
    for (const id of left) {
      const s = (w.get(key(last, id)) ?? 0) * 100 + order.reduce((a, o) => a + (w.get(key(o, id)) ?? 0), 0) * 10 + deg.get(id)!;
      if (s > score) { score = s; best = id; }
    }
    order.push(best);
    left.delete(best);
  }
  const n = order.length;
  const cost = (o: readonly string[]) => {
    const at = new Map(o.map((id, i) => [id, i]));
    let span = 0;
    for (const [x, y] of links) {
      const i = at.get(x);
      const j = at.get(y);
      if (i === undefined || j === undefined) continue;
      const d = Math.abs(i - j);
      span += Math.min(d, n - d);
    }
    return countCrossings(o, links) * 1000 + span;
  };
  let cur = cost(order);
  for (let round = 0; round < 30; round++) {
    let improved = false;
    for (let i = 1; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        [order[i], order[j]] = [order[j], order[i]];
        const c = cost(order);
        if (c < cur) { cur = c; improved = true; } else [order[i], order[j]] = [order[j], order[i]];
      }
    }
    if (!improved) break;
  }
  return order;
}
