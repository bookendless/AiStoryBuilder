/**
 * 新UIのあらすじの駅：段落レール。
 * あらすじは今までどおり project.synopsis に1つの文章として保存する（段落の間は空行）。
 * どの段落が構成のどの段階かは、別の欄 project.synopsisStages に覚えておく。
 *
 * 画像・音声から作った作品や取り込み、旧UIでの編集など、synopsis だけが書き換わることがある。
 * そのときは文章が一致する段落の割り振りだけ残し、ほかは位置から「仮」に割り振り直す。
 * 本文の文字はここでは決して変えない（段落の区切りを足すのは「文の切れ目で分ける」を押したときだけ）。
 *
 * ここは React を使わない計算とプロンプト作りだけを置く。
 */
import type { Project } from '../../types/project/project';
import { STRUCTURE_LABELS, StageDef, StructureKey } from './chapterBoardModel';
import { STAGE_HINTS, seedBlock, stageText, stagesOf, structureOf } from './plotBoardModel';

export interface RailPara {
  text: string;
  /** 構成の段階キー。どこにも入らなければ null（段階未定） */
  stage: string | null;
  /** 位置やAIで割り振っただけで、作者がまだ確かめていない */
  tentative: boolean;
}

export interface SynopsisStages {
  /** 割り振ったときの枠組み */
  structure: string;
  paras: { text: string; stage: string | null; tentative?: boolean }[];
}

export const TARGETS = [500, 1200, 2000] as const;
export const DEFAULT_TARGET = 1200;

/** 改行をそろえ、空行で段落に分ける。空行がなければ改行で分ける */
export function splitParagraphs(text: string): string[] {
  const t = (text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  let parts = t.split(/\n[ \t\u3000]*\n+/);
  if (parts.length === 1 && t.includes('\n')) parts = t.split('\n');
  return parts.map(x => x.trim()).filter(Boolean);
}

/** 段落を保存する形（空の段落は入れない） */
export function joinParagraphs(paras: readonly RailPara[]): string {
  return paras.map(p => p.text.trim()).filter(Boolean).join('\n\n');
}

/** 段落の位置（真ん中）の割合で段階を決める */
export function positionalStage(i: number, n: number, stages: readonly StageDef[]): string | null {
  if (!stages.length || n <= 0) return null;
  const at = Math.min(stages.length - 1, Math.floor(((i + 0.5) / n) * stages.length));
  return stages[at].key;
}

/** レールの順（段階の順、段階未定は最後）に並べ直す。同じ段階の中の順は保つ */
export function sortByStage(paras: readonly RailPara[], stages: readonly StageDef[]): RailPara[] {
  const rank = (p: RailPara) => {
    const i = p.stage ? stages.findIndex(s => s.key === p.stage) : -1;
    return i < 0 ? stages.length : i;
  };
  return paras.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(x => x.p);
}

/**
 * 今の作品の段落レール。
 * 保存した割り振りが今のあらすじと一致すればそのまま使い（空の段落も含む）、
 * 一致しなければ、文章がそのまま残っている段落の割り振りだけ引き継ぎ、ほかは位置から仮に決める。
 */
export function railOf(p: Project): RailPara[] {
  const stages = stagesOf(structureOf(p));
  const texts = splitParagraphs(p.synopsis ?? '');
  const saved = p.synopsisStages;
  const valid = (k: string | null | undefined) => (k && stages.some(s => s.key === k) ? k : null);
  if (saved && saved.structure === structureOf(p) && Array.isArray(saved.paras)) {
    const savedTexts = saved.paras.map(x => (x.text ?? '').trim()).filter(Boolean);
    if (savedTexts.length === texts.length && savedTexts.every((t, i) => t === texts[i])) {
      return sortByStage(saved.paras.map(x => ({ text: x.text ?? '', stage: valid(x.stage), tentative: !!x.tentative })), stages);
    }
  }
  // 割り振りがない・枠組みが違う・外で文章が変わった
  const pool = saved && saved.structure === structureOf(p) && Array.isArray(saved.paras)
    ? saved.paras.filter(x => (x.text ?? '').trim()).map(x => ({ text: x.text.trim(), stage: valid(x.stage), tentative: !!x.tentative, used: false }))
    : [];
  const out = texts.map((text, i): RailPara => {
    const hit = pool.find(x => !x.used && x.text === text);
    if (hit) {
      hit.used = true;
      return { text, stage: hit.stage, tentative: hit.tentative };
    }
    return { text, stage: positionalStage(i, texts.length, stages), tentative: true };
  });
  return sortByStage(out, stages);
}

/** レールを保存する形にする */
export function railPatch(p: Pick<Project, 'plot'>, paras: readonly RailPara[]): Pick<Project, 'synopsis' | 'synopsisStages'> {
  const stages = stagesOf(structureOf(p as Project));
  const sorted = sortByStage(paras, stages);
  return {
    synopsis: joinParagraphs(sorted),
    synopsisStages: {
      structure: structureOf(p as Project),
      paras: sorted.map(x => ({ text: x.text.trim() ? x.text.trim() : '', stage: x.stage, ...(x.tentative ? { tentative: true } : {}) })),
    },
  };
}

export const isTentative = (rail: readonly RailPara[]) => rail.some(x => x.tentative && x.text.trim());
export const undecided = (rail: readonly RailPara[]) => rail.filter(x => !x.stage && x.text.trim());
export const stageParas = (rail: readonly RailPara[], key: string) => rail.filter(x => x.stage === key);
export const stageLength = (rail: readonly RailPara[], key: string) => stageParas(rail, key).reduce((a, x) => a + x.text.trim().length, 0);
export const railLength = (rail: readonly RailPara[]) => rail.reduce((a, x) => a + x.text.trim().length, 0);
export const emptyStages = (rail: readonly RailPara[], stages: readonly StageDef[]) => stages.filter(s => !stageParas(rail, s.key).some(x => x.text.trim()));

/** 文に分ける（かぎかっこの外の句点・感嘆符・疑問符の後ろで切る。文字は変えない） */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  const chars = [...(text ?? '')];
  chars.forEach((ch, i) => {
    cur += ch;
    if ('「『（('.includes(ch)) depth++;
    else if ('」』）)'.includes(ch)) depth = Math.max(0, depth - 1);
    const nextIsEnd = '。！？!?」』）)'.includes(chars[i + 1] ?? '');
    if (depth === 0 && '。！？!?'.includes(ch) && !nextIsEnd) {
      out.push(cur);
      cur = '';
    }
  });
  if (cur) out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}

/**
 * 段落が段階の数より少ないとき、文の切れ目で段階の数まで分ける（文字は変えない）。
 * 文字数の割合で区切り、どの段落にも最低1文入るようにする。
 */
export function splitBySentences(rail: readonly RailPara[], stages: readonly StageDef[]): RailPara[] | null {
  const text = rail.map(x => x.text.trim()).filter(Boolean).join('');
  const sents = splitSentences(text);
  const m = Math.min(stages.length, sents.length);
  if (m < 2) return null;
  const total = sents.reduce((a, s) => a + s.length, 0);
  const groups: string[][] = Array.from({ length: m }, () => []);
  let acc = 0;
  sents.forEach((s, i) => {
    const mid = (acc + s.length / 2) / total;
    let g = Math.min(m - 1, Math.floor(mid * m));
    // 残りの文で残りの段落が埋まるように
    const left = sents.length - i;
    const need = m - 1 - g;
    if (left <= need) g = m - left;
    const lastUsed = groups.reduce((a, x, j) => (x.length ? j : a), -1);
    if (g < lastUsed) g = lastUsed;
    groups[g].push(s);
    acc += s.length;
  });
  const filled = groups.filter(g => g.length);
  return filled.map((g, i) => ({ text: g.join(''), stage: positionalStage(i, filled.length, stages), tentative: true }));
}

/** 構成メモにあって、その段階の段落に出てこない人物名・かぎかっこの語・カタカナ語（最大3つ） */
export function memoDrift(p: Project, rail: readonly RailPara[], key: string): string[] {
  const memo = stageText(p, key);
  const body = stageParas(rail, key).map(x => x.text).join('');
  if (!memo.trim() || !body.trim()) return [];
  const words = new Set<string>();
  (p.characters ?? []).forEach(c => { if (c.name && c.name.length >= 2 && memo.includes(c.name)) words.add(c.name); });
  for (const m of memo.matchAll(/[「『]([^」』]{2,16})[」』]/g)) words.add(m[1]);
  for (const m of memo.matchAll(/[ァ-ヶー]{3,}/g)) if (!/^ー+$/.test(m[0])) words.add(m[0]);
  return [...words].filter(w => !body.includes(w)).slice(0, 3);
}

// ---------------------------------------------------------------------------
// プロンプト
// ---------------------------------------------------------------------------

function railText(rail: readonly RailPara[], stages: readonly StageDef[]): string {
  const lines = stages.map(s => `【${s.label}】${stageParas(rail, s.key).map(x => x.text.trim()).filter(Boolean).join('\n') || '（まだない）'}`);
  const u = undecided(rail);
  if (u.length) lines.push(`【段階未定】${u.map(x => x.text.trim()).join('\n')}`);
  return lines.join('\n');
}

function memoText(p: Project, stages: readonly StageDef[]): string {
  const any = stages.some(s => stageText(p, s.key).trim());
  if (!any) return '（構成はまだ書かれていません）';
  return stages.map(s => `【${s.label}】${stageText(p, s.key).trim() || '（空）'}`).join('\n');
}

export type ParaMode = 'write' | 'fit' | 'shorten' | 'lengthen';

export const PARA_NOTE: Record<ParaMode, string> = {
  write: '構成メモと前後の段落から書いた案',
  fit: '前後の段落につながるよう書き直した案',
  shorten: '短くした案',
  lengthen: '長くした案',
};

/**
 * 1つの段落を書く・書き直す。index はレールの中の位置（write のときは新しい段落を足す段階 key を使う）。
 * 返事は {"text": "..."}
 */
export function buildParaPrompt(p: Project, rail: readonly RailPara[], target: { index: number } | { stage: string }, mode: ParaMode, targetChars: number): string {
  const s = structureOf(p);
  const stages = stagesOf(s);
  const para = 'index' in target ? rail[target.index] : undefined;
  const stageKey = 'index' in target ? para?.stage ?? null : target.stage;
  const stage = stages.find(x => x.key === stageKey);
  const at = 'index' in target ? target.index : (() => {
    // 新しい段落は、その段階の最後に入る
    const si = stages.findIndex(x => x.key === stageKey);
    let pos = 0;
    rail.forEach((x, i) => { const xi = x.stage ? stages.findIndex(y => y.key === x.stage) : stages.length; if (xi <= si) pos = i + 1; });
    return pos - 0.5;
  })();
  const prev = [...rail].map((x, i) => ({ x, i })).filter(({ x, i }) => i < at && x.text.trim()).pop()?.x;
  const next = rail.map((x, i) => ({ x, i })).find(({ x, i }) => i > at && x.text.trim())?.x;
  const per = Math.max(80, Math.round(targetChars / Math.max(1, stages.length)));
  const cur = para?.text.trim() ?? '';
  const task: Record<ParaMode, string> = {
    write: `「${stage?.label ?? '段階未定'}」の段階の段落がまだありません。この段階の構成メモと前後の段落をもとに、この段階のあらすじの段落を書いてください。`,
    fit: '次の段落を、前の段落と次の段落に自然につながるように書き直してください。出来事は変えず、つなぎと語り口を整えます。構成メモにある大事な出来事や人物が抜けていれば入れてください。',
    shorten: '次の段落を、出来事の要点を残して短くしてください。',
    lengthen: '次の段落を、出来事や人物の動き・気持ちを足して少し長くしてください。ほかの段落の内容を先取りしないでください。',
  };
  const len: Record<ParaMode, string> = {
    write: `${per}字前後`,
    fit: `${Math.max(per, cur.length)}字前後`,
    shorten: `${Math.max(40, Math.round(cur.length * 0.6))}字前後`,
    lengthen: `${Math.round(Math.max(cur.length * 1.5, per))}字前後`,
  };
  return `あなたは小説のあらすじ作成を専門とする編集者です。あらすじは${STRUCTURE_LABELS[s]}の段階ごとに段落で書かれています。そのうち1つの段落だけを書きます。

【作品の前提】
${seedBlock(p)}

【構成メモ（${STRUCTURE_LABELS[s]}）】
${memoText(p, stages)}

【今のあらすじ】
${railText(rail, stages)}

【書く段落】${stage ? `${stage.label}（${STAGE_HINTS[stage.key]?.desc ?? ''}）` : '段階未定'}
${prev ? `【前の段落】\n${prev.text.trim()}\n` : ''}${next ? `【次の段落】\n${next.text.trim()}\n` : ''}${cur ? `【この段落の今の文章】\n${cur}\n` : ''}
【依頼】
${task[mode]}
- ほかの段落の内容と矛盾させない
- ${len[mode]}、常体（だ・である調）のあらすじ文で
- 前置きや説明は書かない

【出力形式】
次のJSONだけを出力してください：
{"text": "段落の文章"}`;
}

function jsonShape(stages: readonly StageDef[], what: string): string {
  return `{\n${stages.map(st => `  "${st.label}": "${st.label}の${what}"`).join(',\n')}\n}`;
}

export type WholeMode = 'fromPlot' | 'fromChapters' | 'readable' | 'summary' | 'engaging';

export const WHOLE_LABEL: Record<WholeMode, string> = {
  fromPlot: '構成から書いたあらすじ',
  fromChapters: '章からまとめ直したあらすじ',
  readable: '読みやすくしたあらすじ',
  summary: '目安の字数に縮めたあらすじ',
  engaging: '引き込む語り口にしたあらすじ',
};

function chapterList(p: Project, stages: readonly StageDef[]): string {
  if (!p.chapters.length) return '（章はまだありません）';
  return p.chapters.map((c, i) => {
    const st = stages.find(s => s.key === c.stage);
    return `第${i + 1}章「${c.title || '無題'}」${st ? `［${st.label}］` : ''}：${(c.summary || '（概要なし）').slice(0, 300)}`;
  }).join('\n');
}

/** あらすじ全体の案。段階のラベルをキーにしたJSONで返させる */
export function buildWholePrompt(p: Project, rail: readonly RailPara[], mode: WholeMode, targetChars: number): string {
  const s = structureOf(p);
  const stages = stagesOf(s);
  const per = Math.max(80, Math.round(targetChars / Math.max(1, stages.length)));
  const head = `あなたは小説のあらすじ作成を専門とする編集者です。あらすじを${STRUCTURE_LABELS[s]}の段階ごとの段落で書きます。

【作品の前提】
${seedBlock(p)}

【構成メモ（${STRUCTURE_LABELS[s]}）】
${memoText(p, stages)}
`;
  const tail = `
【出力形式】
段階ごとに1つの段落（${per}字前後、全体で${targetChars}字前後）。常体のあらすじ文で、前置きは書かない。次のJSONだけを出力してください：
${jsonShape(stages, '段落')}`;
  if (mode === 'fromPlot') {
    return `${head}
【依頼】
構成メモに沿って、物語全体のあらすじを書いてください。結末まで書きます。段落どうしが自然につながるようにします。
${tail}`;
  }
  if (mode === 'fromChapters') {
    return `${head}
【章立て】
${chapterList(p, stages)}

【依頼】
章立ての内容を、ネタバレを含めて時系列にまとめ直し、段階ごとの段落にしてください。章に［段階］が付いていればその段階に入れます。章のない段階は、構成メモから補います。
${tail}`;
  }
  const how: Record<'readable' | 'summary' | 'engaging', string> = {
    readable: '文を短くし、つながりをはっきりさせて、読みやすく整えてください。出来事は変えません。',
    summary: `重要な出来事と転換点を残して、全体で${targetChars}字前後に縮めてください。`,
    engaging: '読み手の好奇心を刺激し、先を読みたくなる語り口に整えてください。出来事は変えません。',
  };
  return `${head}
【今のあらすじ】
${railText(rail, stages)}

【依頼】
${how[mode as 'readable' | 'summary' | 'engaging']}
今のあらすじで段落のない段階は、空文字にしてください。
${tail}`;
}

/** AIで段階に振り分け直す。文章は渡すだけで、返すのは段落ごとの段階名 */
export function buildAssignPrompt(p: Project, units: readonly string[]): string {
  const s = structureOf(p);
  const stages = stagesOf(s);
  return `あなたは物語の構成を読む編集者です。次のあらすじの各部分が、${STRUCTURE_LABELS[s]}のどの段階にあたるかを判断してください。文章は変えません。

【段階】
${stages.map(x => `- ${x.label}：${STAGE_HINTS[x.key]?.ph ?? ''}`).join('\n')}

【構成メモ（参考）】
${memoText(p, stages)}

【あらすじ（番号つき）】
${units.map((u, i) => `${i + 1}. ${u}`).join('\n')}

【依頼】
- 物語の順に読み、各部分に段階を1つずつ当てる。段階は前から後ろへ進む（戻らない）
- どの段階にも当てはまらなければ空文字

【出力形式】
番号の順に、段階名だけを並べたJSONを出力してください：
{"stages": ["${stages[0]?.label ?? ''}", "..."]}`;
}

export function parseAssign(raw: string, n: number, stages: readonly StageDef[]): (string | null)[] | null {
  const m = (raw ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o: { stages?: unknown };
  try { o = JSON.parse(m[0]) as { stages?: unknown }; } catch { return null; }
  if (!Array.isArray(o.stages)) return null;
  const norm = (x: string) => x.replace(/[\s（）()・/「」]/g, '');
  const list = o.stages as unknown[];
  const out = Array.from({ length: n }, (_, i) => {
    const v = list[i];
    if (typeof v !== 'string' || !v.trim()) return null;
    const k = norm(v);
    return stages.find(x => norm(x.label) === k || x.key === v || norm(x.label).startsWith(k) || k.startsWith(norm(x.label)))?.key ?? null;
  });
  return out.some(Boolean) ? out : null;
}

/** 振り分けた結果をレールにする（隣り合う同じ段階の文はまとめる） */
export function railFromAssign(units: readonly string[], keys: readonly (string | null)[], merge: boolean): RailPara[] {
  const out: RailPara[] = [];
  units.forEach((u, i) => {
    const last = out[out.length - 1];
    if (merge && last && last.stage === keys[i]) last.text += u;
    else out.push({ text: u, stage: keys[i], tentative: true });
  });
  return out;
}

/** 伏線の候補を拾う。phrase は本文にそのまま出てくる語句 */
export function buildForeshadowPrompt(p: Project): string {
  return `あなたは物語の伏線を設計する編集者です。次のあらすじから、伏線にできそうな語句を拾ってください。

【作品の前提】
${seedBlock(p)}

【あらすじ】
${(p.synopsis ?? '').trim()}

【依頼】
- 後の展開で意味が変わる物・言葉・人物の行動など、伏線として置けるものを3〜6個
- "phrase" はあらすじの中にそのまま出てくる語句（2〜20字）を一字も変えずに写す
- "why" は、どう伏線になるか（どこで回収できそうか）を1文で

【出力形式】
次のJSONだけを出力してください：
{"items": [{"phrase": "あらすじの中の語句", "why": "伏線としての使い方"}]}`;
}

export interface FsCandidate { phrase: string; why: string }

export function parseForeshadow(raw: string, synopsis: string): FsCandidate[] | null {
  const m = (raw ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o: { items?: unknown };
  try { o = JSON.parse(m[0]) as { items?: unknown }; } catch { return null; }
  if (!Array.isArray(o.items)) return null;
  const seen = new Set<string>();
  return o.items.flatMap((it): FsCandidate[] => {
    if (!it || typeof it !== 'object') return [];
    const r = it as Record<string, unknown>;
    const phrase = typeof r.phrase === 'string' ? r.phrase.trim().replace(/^[「『]|[」』]$/g, '') : '';
    if (!phrase || !synopsis.includes(phrase) || seen.has(phrase)) return [];
    seen.add(phrase);
    return [{ phrase, why: typeof r.why === 'string' ? r.why.trim() : '' }];
  });
}

export { STRUCTURE_LABELS };
export type { StructureKey };
