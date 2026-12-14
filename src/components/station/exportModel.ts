/**
 * 新UIの書き出しの駅のしくみ（画面を持たない部分）。
 * - 行き先（投稿サイト・電子書籍・原稿ファイル・設定資料集）ごとの「整え方」
 * - 整えた文字と、変わった所の印（見本に黄色で出す）
 * - 渡す前の点検（ルビの閉じ忘れ・用語集の読みがかなのまま）
 * - 投稿の付属品（紹介文・キャッチコピー・タグ）のAIの頼み方と読み方
 *
 * 整えるのは書き出す文字だけで、本文（chapter.draft）は変えない。
 */
import type { Project } from '../../types/project/project';
import type { Chapter } from '../../types/project/chapter';
import type { ExportContentOptions } from '../../services/exportDocument';
import { parseRubySegments, RubySegment } from '../../utils/rubyUtils';
import { parseJsonObject, parseJsonObjectArray } from '../../utils/jsonExtract';

// ---------------------------------------------------------------------------
// 行き先と整え方
// ---------------------------------------------------------------------------

export type DestKey = 'web' | 'epub' | 'text' | 'book';
export type WebSite = 'narou' | 'kakuyomu';
export type BlankMode = 'keep' | 'each' | 'tight';
/** 原稿ファイルでのルビ・傍点の扱い */
export type TextRuby = 'keep' | 'plain' | 'paren';
export type HeadingStyle = 'num' | 'title' | 'none';
export type BookPreset = 'full' | 'set' | 'draft';

export interface FormatPrefs {
  /** 段落の頭を一字下げる */
  indent: boolean;
  blank: BlankMode;
  /** …と―を2つ組にそろえる */
  dots: boolean;
  /** ！？のあとを一字空ける */
  bang: boolean;
}

export interface ExportPrefs {
  dest: DestKey;
  web: FormatPrefs & { site: WebSite; epmax: number; split: boolean };
  epub: FormatPrefs & { vertical: boolean; heading: HeadingStyle; tcy: boolean; author: string; intro: boolean; synopsis: boolean };
  text: FormatPrefs & { ext: 'txt' | 'md'; ruby: TextRuby; heading: HeadingStyle };
  book: { preset: BookPreset; sec: ExportContentOptions; title: boolean };
}

export const BOOK_PRESETS: Record<BookPreset, ExportContentOptions> = {
  full: { basicInfo: true, characters: true, plot: true, synopsis: true, chapters: true, imageBoard: true, draft: true, glossary: true, relationships: true, timeline: true, worldSettings: true, foreshadowings: true, memo: true, htmlIncludeImages: true },
  set: { basicInfo: true, characters: true, plot: true, synopsis: true, chapters: true, imageBoard: true, draft: false, glossary: true, relationships: true, timeline: true, worldSettings: true, foreshadowings: true, memo: false, htmlIncludeImages: true },
  draft: { basicInfo: false, characters: false, plot: false, synopsis: false, chapters: false, imageBoard: false, draft: true, glossary: false, relationships: false, timeline: false, worldSettings: false, foreshadowings: false, memo: false, htmlIncludeImages: true },
};

export const BOOK_SECTIONS: { key: Exclude<keyof ExportContentOptions, 'htmlIncludeImages'>; label: string }[] = [
  { key: 'basicInfo', label: '基本情報' },
  { key: 'characters', label: 'キャラクター' },
  { key: 'plot', label: 'プロット' },
  { key: 'synopsis', label: 'あらすじ' },
  { key: 'chapters', label: '章立て' },
  { key: 'imageBoard', label: 'イメージボード' },
  { key: 'draft', label: '本文' },
  { key: 'glossary', label: '用語集' },
  { key: 'relationships', label: '相関図' },
  { key: 'timeline', label: 'タイムライン' },
  { key: 'worldSettings', label: '世界観' },
  { key: 'foreshadowings', label: '伏線' },
  { key: 'memo', label: 'クイックメモ' },
];

export const DEFAULT_PREFS: ExportPrefs = {
  dest: 'web',
  web: { site: 'narou', indent: true, blank: 'keep', dots: true, bang: true, epmax: 5000, split: false },
  epub: { vertical: true, indent: true, blank: 'keep', dots: true, bang: true, heading: 'num', tcy: true, author: '', intro: true, synopsis: false },
  text: { ext: 'txt', indent: false, blank: 'keep', dots: false, bang: false, ruby: 'keep', heading: 'num' },
  book: { preset: 'full', sec: BOOK_PRESETS.full, title: true },
};

export const DESTS: { key: DestKey; label: string; desc: string }[] = [
  { key: 'web', label: '投稿サイト', desc: '1話ずつ、題と本文をコピーして投稿フォームへ貼る' },
  { key: 'epub', label: '電子書籍（EPUB）', desc: '1冊のファイルにまとめる。読書アプリで読める' },
  { key: 'text', label: '原稿ファイル', desc: '本文だけを保存。別のアプリで続けるとき' },
  { key: 'book', label: '設定資料集（HTML）', desc: '人物・世界観・プロットをまとめて読む用' },
];

export const SITE_LABEL: Record<WebSite, string> = { narou: '小説家になろう', kakuyomu: 'カクヨム' };

/** 保存されている好み（欠けや古い形を含む）を、今の形にそろえる */
export function normalizePrefs(saved: unknown): ExportPrefs {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<ExportPrefs>;
  const dest = DESTS.some(d => d.key === s.dest) ? (s.dest as DestKey) : DEFAULT_PREFS.dest;
  const book = { ...DEFAULT_PREFS.book, ...(s.book ?? {}) };
  return {
    dest,
    web: { ...DEFAULT_PREFS.web, ...(s.web ?? {}) },
    epub: { ...DEFAULT_PREFS.epub, ...(s.epub ?? {}) },
    text: { ...DEFAULT_PREFS.text, ...(s.text ?? {}) },
    book: { ...book, sec: { ...BOOK_PRESETS[book.preset] ?? BOOK_PRESETS.full, ...(s.book?.sec ?? {}) } },
  };
}

// ---------------------------------------------------------------------------
// 整える
// ---------------------------------------------------------------------------

/** 見本の印（私用領域の文字。本文には出てこない） */
const MA = '\uE000';
const MB = '\uE001';
const mark = (s: string) => MA + s + MB;
const MARK_CHARS = /[\uE000\uE001]/g;

export const stripMarks = (s: string) => s.replace(MARK_CHARS, '');

/** ルビ・傍点の扱い。web はサイトに合わせ、epub は組むので記法のまま渡す */
export type RubyOut = 'keep' | 'narou' | 'plain' | 'paren';

export interface FormatCounts {
  indent: number;
  blank: number;
  dots: number;
  bang: number;
  ruby: number;
  tcy: number;
}

export interface Formatted {
  /** 印つきの文字。書き出すときは stripMarks で外す */
  text: string;
  counts: FormatCounts;
  total: number;
}

export const COUNT_LABEL: Record<keyof FormatCounts, string> = {
  indent: '一字下げ',
  blank: '空行',
  dots: '…と―',
  bang: '！？のあと',
  ruby: 'ルビ・傍点',
  tcy: '縦に組む数字',
};

/** ルビ・傍点の記法（rubyUtils と同じ形） */
const KANJI_CLASS = '\\u4E00-\\u9FFF\\u3400-\\u4DBF\\uF900-\\uFAFF々〆ヶヵ〇';
const rubyPattern = () => new RegExp(
  '《《([^《》\\n]+?)》》' +
  '|[｜|]([^《》｜|\\n]*?)《([^《》\\n]+?)》' +
  `|([${KANJI_CLASS}]+)《([^《》\\n]+?)》`,
  'g',
);

/** 場面の区切りの行（◇・＊など） */
export const isSceneBreak = (line: string) => /^[\s\u3000]*([◇◆＊*※☆★■□・]|\* \*|＊ ＊)[\s\u3000◇◆＊*※☆★■□・]*$/.test(line) && line.trim().length > 0;

/** 縦中横にする数字（1〜2桁の半角数字） */
export const TCY_PATTERN = /(?<![0-9])[0-9]{1,2}(?![0-9])/g;

/**
 * 本文を行き先に合わせて整える。変わった所には印を付ける。
 * tcy は数えるだけで、文字は変えない（組むときに縦中横にする）。
 */
export function formatText(raw: string, f: FormatPrefs, ruby: RubyOut, opts: { tcy?: boolean } = {}): Formatted {
  const counts: FormatCounts = { indent: 0, blank: 0, dots: 0, bang: 0, ruby: 0, tcy: 0 };
  let lines = stripMarks(raw ?? '').replace(/\r\n?/g, '\n').split('\n');

  if (f.blank === 'tight') {
    const out: string[] = [];
    for (const l of lines) {
      if (!l.trim() && out.length && !out[out.length - 1].trim()) { counts.blank++; continue; }
      out.push(l);
    }
    lines = out;
  }

  lines = lines.map(l => {
    if (!l.trim() || isSceneBreak(l)) return l;
    let s = l;
    if (f.dots) {
      const pair = (ch: string) => (m: string) => (m.length % 2 ? (counts.dots++, mark(ch.repeat(m.length + 1))) : m);
      s = s.replace(/…+/g, pair('…')).replace(/―+/g, pair('―'));
    }
    if (f.bang) {
      s = s.replace(/[！？!?]+(?=[^\s\u3000」』）)】！？!?\uE000\uE001])/g, m => (counts.bang++, m + mark('\u3000')));
    }
    if (ruby === 'narou') {
      s = s.replace(rubyPattern(), (m, emphasis?: string) => {
        if (emphasis === undefined) return m;
        counts.ruby++;
        return mark(Array.from(emphasis).map(ch => (/\s/.test(ch) ? ch : `｜${ch}《・》`)).join(''));
      });
    } else if (ruby === 'plain' || ruby === 'paren') {
      s = s.replace(rubyPattern(), (_m, emphasis?: string, eBase?: string, eRuby?: string, aBase?: string, aRuby?: string) => {
        counts.ruby++;
        if (emphasis !== undefined) return mark(emphasis);
        if (eRuby !== undefined) {
          if (!eBase) return mark(`《${eRuby}》`);
          return mark(ruby === 'plain' ? eBase : `${eBase}（${eRuby}）`);
        }
        return mark(ruby === 'plain' ? aBase ?? '' : `${aBase}（${aRuby}）`);
      });
    }
    if (f.indent && !/^[\u3000「『（(〈【《［〔“"]/.test(l)) {
      s = mark('　') + s;
      counts.indent++;
    }
    if (opts.tcy) counts.tcy += (stripMarks(s).match(TCY_PATTERN) ?? []).length;
    return s;
  });

  if (f.blank === 'each') {
    const out: string[] = [];
    lines.forEach((l, i) => {
      out.push(l);
      const next = lines[i + 1];
      if (l.trim() && next !== undefined && next.trim()) { out.push(mark('')); counts.blank++; }
    });
    lines = out;
  }

  const text = lines.join('\n');
  const total = (Object.values(counts) as number[]).reduce((a, b) => a + b, 0);
  return { text, counts, total };
}

/** 印つきの文字を、印のある所とない所に分ける（見本の表示用）。空の印は「足した空行」 */
export function markSegments(text: string): { text: string; mark: boolean }[] {
  const out: { text: string; mark: boolean }[] = [];
  const re = /\uE000([\s\S]*?)\uE001/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), mark: false });
    out.push({ text: m[1], mark: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false });
  return out;
}

/** 印つきの1行を、ルビ・傍点の部品に分ける（見本で組むとき用） */
export function richSegments(line: string): { seg: RubySegment; mark: boolean }[] {
  return markSegments(line).flatMap(part => parseRubySegments(part.text).map(seg => ({ seg, mark: part.mark })));
}

/** 行き先ごとの「ルビ・傍点の扱い」 */
export function rubyOutOf(p: ExportPrefs): RubyOut {
  if (p.dest === 'web') return p.web.site === 'narou' ? 'narou' : 'keep';
  if (p.dest === 'text') return p.text.ruby;
  return 'keep';
}

/** いまの行き先の整え方 */
export function formatPrefsOf(p: ExportPrefs): FormatPrefs {
  if (p.dest === 'web') return p.web;
  if (p.dest === 'epub') return p.epub;
  return p.text;
}

export function formatFor(p: ExportPrefs, text: string): Formatted {
  return formatText(text, formatPrefsOf(p), rubyOutOf(p), { tcy: p.dest === 'epub' && p.epub.vertical && p.epub.tcy });
}

/** 章の見出し */
export function headingOf(ch: Pick<Chapter, 'title'>, index: number, style: HeadingStyle): string {
  const title = ch.title?.trim() || '';
  if (style === 'none') return '';
  if (style === 'title') return title || `第${index + 1}章`;
  return title ? `第${index + 1}章\u3000${title}` : `第${index + 1}章`;
}

// ---------------------------------------------------------------------------
// 話（投稿サイト）と、長い話を分ける
// ---------------------------------------------------------------------------

export interface Episode {
  key: string;
  chapterId: string;
  chapterIndex: number;
  /** 分けたときの何番目か（分けないときは 0） */
  part: 0 | 1 | 2;
  title: string;
  text: string;
  chars: number;
}

export const charCount = (s: string) => Array.from(s.replace(/\s/g, '')).length;

/** 話の呼び名（第3話・第3話（前）） */
export const epLabel = (ep: Pick<Episode, 'chapterIndex' | 'part'>) => `第${ep.chapterIndex + 1}話${ep.part === 1 ? '（前）' : ep.part === 2 ? '（後）' : ''}`;

/** 本文を、真ん中にいちばん近い場面の区切りで2つに分ける。区切りがなければ null */
export function splitAtSceneBreak(text: string): [string, string] | null {
  const lines = text.split('\n');
  const total = text.length;
  let best = -1;
  let bestGap = Infinity;
  let pos = 0;
  lines.forEach((l, i) => {
    if (isSceneBreak(l) && i > 0 && i < lines.length - 1) {
      const gap = Math.abs(pos - total / 2);
      if (gap < bestGap) { bestGap = gap; best = i; }
    }
    pos += l.length + 1;
  });
  if (best < 0) return null;
  const a = lines.slice(0, best).join('\n').replace(/\n+$/, '');
  const b = lines.slice(best + 1).join('\n').replace(/^\n+/, '');
  return a.trim() && b.trim() ? [a, b] : null;
}

/** 投稿する話の並び。本文のない章は飛ばす。split なら目安を超える話を場面の区切りで分ける */
export function episodesOf(p: Project, epmax: number, split: boolean): Episode[] {
  const out: Episode[] = [];
  p.chapters.forEach((ch, i) => {
    const text = ch.draft ?? '';
    if (!text.trim()) return;
    const title = ch.title?.trim() || `第${i + 1}章`;
    const chars = charCount(text);
    const halves = split && chars > epmax ? splitAtSceneBreak(text) : null;
    if (halves) {
      out.push({ key: `${ch.id}#1`, chapterId: ch.id, chapterIndex: i, part: 1, title: `${title}（前編）`, text: halves[0], chars: charCount(halves[0]) });
      out.push({ key: `${ch.id}#2`, chapterId: ch.id, chapterIndex: i, part: 2, title: `${title}（後編）`, text: halves[1], chars: charCount(halves[1]) });
    } else {
      out.push({ key: ch.id, chapterId: ch.id, chapterIndex: i, part: 0, title, text, chars });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// 渡す前の点検
// ---------------------------------------------------------------------------

export interface BrokenRuby {
  chapterId: string;
  chapterIndex: number;
  line: number;
  snippet: string;
  /** 自動で閉じられるか */
  fixable: boolean;
}

/** その行に、閉じていないルビ・傍点の記法が残っているか */
export function hasBrokenRuby(line: string): boolean {
  // 正しい記法と、ふつうの括弧として閉じている《…》を除いて、残った《》を見る
  const rest = line.replace(rubyPattern(), '').replace(/《[^《》\n]*》/g, '');
  return /[《》]/.test(rest);
}

const KANA = 'ぁ-んァ-ヶー・';
/** 読みのかなのあとで閉じ忘れた《を閉じる。直せなければ null */
export function closeRuby(line: string): string | null {
  const fixed = line.replace(new RegExp(`《([${KANA}]+)(?![${KANA}》])`, 'g'), '《$1》');
  return fixed !== line && !hasBrokenRuby(fixed) ? fixed : null;
}

export function findBrokenRuby(p: Project): BrokenRuby[] {
  const out: BrokenRuby[] = [];
  p.chapters.forEach((ch, i) => {
    (ch.draft ?? '').split('\n').forEach((l, n) => {
      if (!hasBrokenRuby(l)) return;
      const at = Math.max(0, l.search(/[《》]/) - 8);
      out.push({ chapterId: ch.id, chapterIndex: i, line: n, snippet: l.slice(at, at + 24), fixable: closeRuby(l) !== null });
    });
  });
  return out;
}

/** 閉じ忘れたルビを閉じた本文（直せる行だけ直す） */
export function fixBrokenRubyIn(draft: string): string {
  return draft.split('\n').map(l => (hasBrokenRuby(l) ? closeRuby(l) ?? l : l)).join('\n');
}

export interface KanaVariant {
  chapterId: string;
  chapterIndex: number;
  term: string;
  reading: string;
  count: number;
}

const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * 用語集にある語が、読みのかなのまま書かれている所（ルビの中は除く）。
 * わざとかなで書くこともあるので、点検では「任意」として出す。
 */
export function findKanaVariants(p: Project): KanaVariant[] {
  const terms = (p.glossary ?? [])
    .map(g => ({ term: g.term?.trim() ?? '', reading: toHiragana((g.reading ?? '').trim()) }))
    .filter(g => g.term && g.reading.length >= 3 && /[一-鿿]/.test(g.term) && /^[ぁ-んー]+$/.test(g.reading));
  if (!terms.length) return [];
  const out: KanaVariant[] = [];
  p.chapters.forEach((ch, i) => {
    const body = (ch.draft ?? '').replace(/《[^《》\n]*》/g, m => ' '.repeat(m.length));
    terms.forEach(t => {
      const count = body.split(t.reading).length - 1;
      if (count) out.push({ chapterId: ch.id, chapterIndex: i, term: t.term, reading: t.reading, count });
    });
  });
  return out;
}

/** 読みのかなを用語集の表記にそろえた本文（ルビの中は変えない） */
export function unifyKana(draft: string, reading: string, term: string): string {
  return draft.split(/(《[^《》\n]*》)/).map(part => (part.startsWith('《') ? part : part.split(reading).join(term))).join('');
}

// ---------------------------------------------------------------------------
// 投稿の付属品（AI）
// ---------------------------------------------------------------------------

export interface KitTake {
  note: string;
  text: string;
}

function kitContext(p: Project): string {
  const chars = (p.characters ?? []).slice(0, 6).map(c => `- ${c.name || '名前なし'}${c.role ? `（${c.role}）` : ''}`).join('\n');
  const plot = p.plot ?? ({} as Project['plot']);
  return [
    `作品タイトル: ${p.title || '（無題）'}`,
    `ジャンル: ${p.mainGenre || p.genre || '（未設定）'}${p.subGenre ? ` / ${p.subGenre}` : ''}`,
    `読者: ${p.targetReader || '（未設定）'}`,
    p.description?.trim() ? `今の紹介文: ${p.description.trim().slice(0, 400)}` : '',
    plot.theme ? `テーマ: ${plot.theme}` : '',
    plot.hook ? `フック: ${plot.hook}` : '',
    plot.protagonistGoal ? `主人公の目的: ${plot.protagonistGoal}` : '',
    plot.mainObstacle ? `障害: ${plot.mainObstacle}` : '',
    chars ? `登場人物:\n${chars}` : '',
    p.synopsis?.trim() ? `あらすじ:\n${p.synopsis.trim().slice(0, 1500)}` : '',
  ].filter(Boolean).join('\n');
}

/** 投稿用の紹介文を3案（結末は明かさない） */
export function buildIntroPrompt(p: Project, max: number): string {
  return `あなたは小説投稿サイトに作品を載せる作者を手伝う編集者です。作品ページに載せる紹介文を3案、違う書き方で作ってください。

${kitContext(p)}

【依頼】
- 各案は${max}文字以内の日本語。結末や大きな仕掛けは明かさない
- 3案は書き方をはっきり変える（例：短く／人物から／引きを強く）
- "note" は書き方の名前（2〜6文字）

【出力形式】
次のJSONだけを出力してください：
{"items": [{"note": "書き方", "text": "紹介文"}, {"note": "書き方", "text": "紹介文"}, {"note": "書き方", "text": "紹介文"}]}`;
}

/** キャッチコピーを3案 */
export function buildCatchPrompt(p: Project): string {
  return `あなたは小説投稿サイトに作品を載せる作者を手伝う編集者です。作品のキャッチコピー（一行の宣伝文）を3案、違う方向で作ってください。

${kitContext(p)}

【依頼】
- 各案は35文字以内の一行。結末は明かさない
- 3案は方向をはっきり変える（例：問いかけ／情景／人物）
- "note" は方向の名前（2〜6文字）

【出力形式】
次のJSONだけを出力してください：
{"items": [{"note": "方向", "text": "キャッチコピー"}, {"note": "方向", "text": "キャッチコピー"}, {"note": "方向", "text": "キャッチコピー"}]}`;
}

/** タグの候補 */
export function buildTagsPrompt(p: Project, current: string[]): string {
  return `あなたは小説投稿サイトに作品を載せる作者を手伝う編集者です。作品に付けるタグの候補を8つ挙げてください。

${kitContext(p)}
${current.length ? `今のタグ: ${current.join('、')}` : ''}

【依頼】
- 投稿サイトで読者が探すときに使う、短い語（2〜8文字）
- ジャンル・設定・雰囲気・主人公の種類などを混ぜる。今のタグと同じものは出さない

【出力形式】
次のJSONだけを出力してください：
{"tags": ["タグ", "タグ", "タグ", "タグ", "タグ", "タグ", "タグ", "タグ"]}`;
}

export function parseTakes(raw: string): KitTake[] | null {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const o = parseJsonObject<{ items?: unknown }>(raw);
  const arr = Array.isArray(o?.items) ? (o!.items as Record<string, unknown>[]) : parseJsonObjectArray<Record<string, unknown>>(raw);
  if (!arr) return null;
  const out = arr.filter(x => x && typeof x === 'object')
    .map(x => ({ note: s(x.note ?? x.dir) || 'AIの案', text: s(x.text ?? x.content) }))
    .filter(x => x.text);
  return out.length ? out.slice(0, 3) : null;
}

export function parseTags(raw: string, current: string[]): string[] | null {
  const o = parseJsonObject<{ tags?: unknown }>(raw);
  const list = Array.isArray(o?.tags) ? o!.tags : null;
  if (!list) return null;
  const have = new Set(current);
  const out = [...new Set(list.filter((t): t is string => typeof t === 'string').map(t => t.replace(/^#/, '').trim()).filter(t => t && t.length <= 20 && !have.has(t)))];
  return out.length ? out.slice(0, 12) : null;
}
