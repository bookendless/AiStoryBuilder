/**
 * 視点限定の記憶をプロンプト用の文章に組み立てる（憑依チャット・キャラ日記用）
 *
 * 渡すのはその人物が知っている出来事と本人の状態だけ。知らない出来事は件数のみ伝え、
 * 内容は一切含めない。予算を超えるときは古い出来事の引用から削り、次に古い出来事そのものを省く。
 * 【いまのあなた】と【あなたの認識】は削らない。
 */
import type { Project } from '../../types/project';
import type { NarrativeField, NarrativeValue } from '../../types/narrative';
import type { Perspective, PerspectiveEvent, PerspectiveMode } from './perspective';

/** 記憶ブロック全体の文字数上限（CHARACTER_PROMPT_CAP 24000 のうち会話履歴 8000 と設定・指示を除いた分） */
export const PERSPECTIVE_MEMORY_BUDGET = 10000;
/** 選んだ章の本文から切り出す抜粋の上限 */
export const PERSPECTIVE_EXCERPT_BUDGET = 4000;
/** 引用を含む文の範囲まで広げるときの、引用の前後それぞれの上限 */
const SENTENCE_REACH = 100;
const SENTENCE_END = /[。！？!?\n」]/;
const QUOTE_LIMIT = 120;

const STATE_FIELDS: Array<[NarrativeField, string]> = [['location', '現在地'], ['goal', '目標'], ['condition', '身体・感情'], ['possessions', '所持品'], ['relationships', '関係']];

export function chapterLabel(project: Project, chapterId: string | undefined): string {
  const index = project.chapters.findIndex(c => c.id === chapterId);
  if (index < 0) return '';
  const title = project.chapters[index].title?.trim();
  return `第${index + 1}章${title ? `「${title}」` : ''}`;
}

/** 画面に出す記憶の時点の説明 */
export function perspectiveLabel(project: Project, p: Perspective): string {
  if (p.status === 'ok') return `${chapterLabel(project, p.throughChapterId)}終了時点の記憶で話します`;
  if (p.status === 'partial') return `${chapterLabel(project, p.throughChapterId)}終了時点の記憶で話します（${chapterLabel(project, p.blockedChapterId)}の物語状態が未確定です）`;
  if (p.status === 'unavailable') return '物語状態が未確定のため、記憶の範囲を制限していません';
  return '記憶の範囲を制限していません（物語状態管理がオフです）';
}

export const isScoped = (p: Perspective) => p.status === 'ok' || p.status === 'partial';

export interface PerspectiveMemory {
  /** 記憶ブロック（【いまのあなた】〜【知らないこと】） */
  memory: string;
  /** 選んだ章の本文のうち、本人が関わった場面の抜粋。なければ空 */
  excerpt: string;
}

const name = (project: Project, id: string | undefined) => project.characters.find(c => c.id === id)?.name ?? '';
const valueText = (project: Project, v: NarrativeValue) => `${v.text}${v.relatedCharacterId ? `（相手: ${name(project, v.relatedCharacterId) || '不明'}）` : ''}`;

const GROUPS: Array<{ title: string; modes: PerspectiveMode[] }> = [
  { title: 'あなたが体験・目撃したこと', modes: ['witnessed', 'legacy'] },
  { title: '人から聞いたこと（真偽は分からない）', modes: ['told'] },
  { title: 'あなたが推測していること', modes: ['inferred'] },
  { title: '誰もが知っていること', modes: ['public'] },
];

function eventLine(project: Project, e: PerspectiveEvent, withQuote: boolean): string {
  const where = chapterLabel(project, e.event.source.chapterId);
  const from = e.mode === 'told' && e.fromCharacterId ? `（${name(project, e.fromCharacterId) || '誰か'}から聞いた）` : '';
  const time = e.event.storyTime ? `／${e.event.storyTime}` : '';
  const quote = withQuote && e.event.source.quote ? `\n  本文:「${e.event.source.quote.slice(0, QUOTE_LIMIT)}${e.event.source.quote.length > QUOTE_LIMIT ? '…' : ''}」` : '';
  return `・[${where}${time}] ${e.event.description}${from}${quote}`;
}

function memoryText(project: Project, p: Perspective, events: PerspectiveEvent[], quoteFrom: number, omitted: number): string {
  const sections: string[] = [];
  const state = STATE_FIELDS.flatMap(([field, label]) => {
    const values = p.fields[field];
    return values?.length ? [`・${label}: ${values.map(v => valueText(project, v)).join(' / ')}`] : [];
  });
  sections.push(`【いまのあなた】\n${state.length ? state.join('\n') : '・（記録なし）'}`);
  for (const group of GROUPS) {
    const lines = events.map((e, i) => group.modes.includes(e.mode) ? eventLine(project, e, i >= quoteFrom) : '').filter(Boolean);
    if (lines.length) sections.push(`【${group.title}】\n${lines.join('\n')}`);
  }
  if (omitted > 0) sections.push(`（さらに古い記憶が${omitted}件ありますが、細部はおぼろげです）`);
  const knowledge = p.fields.knowledge ?? [];
  const labels = { known: '知っている', believed: 'そう信じている（事実とは限らない）', explicitlyUnknown: '知らない・分からないと自覚している' } as const;
  if (knowledge.length) sections.push(`【あなたの認識】\n${knowledge.map(v => `・[${labels[v.knowledge ?? 'known']}] ${valueText(project, v)}`).join('\n')}`);
  sections.push(`【あなたが知らないこと】\n${p.hiddenCount > 0 ? `物語の中には、あなたが居合わせず誰からも聞いていない出来事が${p.hiddenCount}件あります。その内容をあなたは知りません。` : 'あなたが把握していない出来事の記録はありません。ただし上に書かれていないことは知らないものとして扱ってください。'}`);
  return sections.join('\n\n');
}

/**
 * 引用を、それを含む文の切れ目まで広げる。前後の別の文は含めない
 * （隣の文に本人がいない場面が書かれていることがあるため）。
 */
function sentenceSpan(body: string, start: number, end: number): [number, number] {
  let s = start;
  while (s > 0 && start - s < SENTENCE_REACH && !SENTENCE_END.test(body[s - 1])) s--;
  let e = end;
  while (e < body.length && e - end < SENTENCE_REACH && !SENTENCE_END.test(body[e - 1] ?? '')) e++;
  return [s, e];
}

/** 本人が目撃した出来事・本人の状態の出典を含む文だけを、選んだ章の本文から切り出す */
function buildExcerpt(project: Project, p: Perspective, budget: number): string {
  if (p.throughChapterId !== p.requestedChapterId) return '';
  const chapter = project.chapters.find(c => c.id === p.requestedChapterId);
  const body = chapter?.draft ?? '';
  if (!body) return '';
  const spans: Array<[number, number]> = [];
  for (const e of p.events) {
    if (e.event.source.chapterId === chapter!.id && (e.mode === 'witnessed' || e.mode === 'legacy') && e.event.source.kind === 'text') spans.push([e.event.source.start, e.event.source.end]);
  }
  for (const values of Object.values(p.fields)) {
    for (const v of values ?? []) if (v.source.chapterId === chapter!.id && v.source.kind === 'text') spans.push([v.source.start, v.source.end]);
  }
  if (!spans.length) return '';
  const windows = spans.map(([s, e]) => sentenceSpan(body, s, e)).sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else merged.push([...w]);
  }
  const parts: string[] = [];
  let used = 0;
  for (const [s, e] of merged) {
    const text = body.slice(s, e);
    if (used + text.length + 4 > budget) break;
    parts.push(text);
    used += text.length + 4;
  }
  return parts.join('\n……\n');
}

export function buildPerspectiveMemory(project: Project, p: Perspective, budget = PERSPECTIVE_MEMORY_BUDGET, excerptBudget = PERSPECTIVE_EXCERPT_BUDGET): PerspectiveMemory {
  const events = p.events;
  // 1) 全件・引用つき → 2) 古いものから引用を外す → 3) 古いものから省く
  let quoteFrom = 0;
  let omitted = 0;
  let memory = memoryText(project, p, events, quoteFrom, omitted);
  while (memory.length > budget && quoteFrom < events.length) {
    quoteFrom = Math.min(events.length, quoteFrom + Math.max(1, Math.ceil(events.length / 10)));
    memory = memoryText(project, p, events, quoteFrom, omitted);
  }
  while (memory.length > budget && omitted < events.length) {
    omitted = Math.min(events.length, omitted + Math.max(1, Math.ceil(events.length / 10)));
    // この段階では引用はすべて外れている
    memory = memoryText(project, p, events.slice(omitted), events.length, omitted);
  }
  return { memory, excerpt: buildExcerpt(project, p, excerptBudget) };
}
