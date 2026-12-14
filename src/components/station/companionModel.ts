import { useProject } from '../../contexts/useProject';
import { usePendingResult } from '../../contexts/usePendingResult';
import type { Project } from '../../types/project/project';
import type { Station } from './stationModel';
import type { CompanionMode, StationSelection } from './selection';
import { STRUCTURE_STAGES } from './chapterBoardModel';
import { railOf } from './synopsisRailModel';
import { fieldOf, isSeedKey, seedValue } from './seedModel';
import { getFinding } from './reviewStore';

/** 構成の段階キーの名前（今の枠組みで探し、なければ全部の枠組みから） */
function stageLabel(key: string, project: Project | null): string {
  const s = project?.plot?.structure;
  const own = s ? STRUCTURE_STAGES[s]?.find(x => x.key === key) : undefined;
  return (own ?? Object.values(STRUCTURE_STAGES).flat().find(x => x.key === key))?.label ?? key;
}

export const COMPANION_LABELS: Record<CompanionMode, string> = {
  next: '次の一手',
  sel: '選択中',
  ai: 'AI相談',
  memo: 'メモ',
};


export function describeSelection(sel: StationSelection, project: Project | null): string {
  if (!sel) return '';
  if (sel.kind === 'character') {
    const c = project?.characters.find(x => x.id === sel.id);
    return `人物：${c?.name || '名前なし'}`;
  }
  if (sel.kind === 'chapter') {
    const i = project?.chapters.findIndex(x => x.id === sel.id) ?? -1;
    const c = i >= 0 ? project?.chapters[i] : undefined;
    return c ? `第${i + 1}章「${c.title || '無題'}」` : '章（見つかりません）';
  }
  if (sel.kind === 'stage') return `構成の段階「${stageLabel(sel.key, project)}」`;
  if (sel.kind === 'paragraph') {
    const p = project ? railOf(project)[sel.index] : undefined;
    return p ? `あらすじの段落（${p.stage ? stageLabel(p.stage, project) : '段階未定'}）` : 'あらすじの段落';
  }
  if (sel.kind === 'finding') return `所見「${getFinding(sel.id)?.title ?? ''}」`;
  if (sel.kind === 'seedField') return isSeedKey(sel.key) ? `問い「${fieldOf(sel.key).label}」` : '物語の種の問い';
  const t = sel.text.replace(/\s+/g, ' ');
  return `文：「${t.length > 24 ? `${t.slice(0, 24)}…` : t}」`;
}


export function useProjectPending() {
  const { currentProject } = useProject();
  const { pendingResults } = usePendingResult();
  return pendingResults.filter(r => !r.projectId || r.projectId === currentProject?.id);
}


const QUICK: Partial<Record<Station['key'], { label: string; text: string }[]>> = {
  plot1: [
    { label: '物語の引きを強くする', text: '物語の引き（冒頭の魅力）を強くする案を3つください。' },
    { label: '結末の候補を3つ', text: 'テーマと主人公の目標に合う結末の候補を3つ、違う方向でください。' },
  ],
  character: [
    { label: '足りない役割は？', text: '今の登場人物に足りない物語上の役割（ライバル・導き手など）を教えてください。' },
    { label: '主人公の弱点', text: '主人公の弱点を、物語の主要な障害と結びつけて考えてください。' },
  ],
  plot2: [
    { label: '中盤のたるみ', text: '構成の中で、話がたるみそうな所を指摘してください。' },
    { label: '転換点を強く', text: '物語の転換点の驚きを強くする案をください。' },
  ],
  synopsis: [
    { label: '論理の穴', text: 'あらすじの中で、因果が弱い・説明が足りない所を指摘してください。' },
    { label: '伏線の候補', text: 'あらすじから、伏線にできそうな要素を拾ってください。' },
  ],
  chapter: [
    { label: '章の配分', text: '章立ての配分（どこが長すぎ・短すぎか）を見てください。' },
    { label: '盛り上がりの位置', text: '章ごとの盛り上がりの位置が適切か見てください。' },
  ],
  draft: [
    { label: 'この章の山場', text: 'いま開いている章の山場をどこに置くとよいか考えてください。' },
    { label: '次の章へのつなぎ', text: 'いま開いている章の終わりから、次の章へ自然につなぐ案をください。' },
    { label: '描写の足りない所', text: 'いま開いている章で、描写が足りない所を教えてください。' },
  ],
  review: [{ label: '直す順番', text: '作品を直すなら、優先して手を付けるべき所を3つ教えてください。' }],
  export: [
    { label: '紹介文の書き出し', text: '作品紹介文の最初の一文を、もっと引きのある形にする案をください。' },
    { label: '話の切りどころ', text: '長い章を2話に分けて投稿するなら、どこで切るとよいか考えてください。' },
    { label: 'サブタイトル', text: '各話のサブタイトルを、並べたときに流れが見える形に直す案をください。' },
  ],
};

export function quickAsksFor(station: Station | null, sel: StationSelection, project: Project | null) {
  const base = station ? QUICK[station.key] ?? [] : [];
  if (sel?.kind === 'character') {
    const name = project?.characters.find(c => c.id === sel.id)?.name;
    if (name) return [{ label: `${name}について`, text: `${name}の描写で足りない所や、掘り下げられる所を教えてください。` }, ...base];
  }
  if (sel?.kind === 'chapter') {
    const label = describeSelection(sel, project);
    return [
      { label: 'この章の役割は？', text: `${label}は物語の中でどんな役割を果たしていますか。弱ければ強める案もください。` },
      { label: '分けるべき？', text: `${label}は1章のままでよいか、分けるか前後とまとめるべきか考えてください。` },
      ...base,
    ];
  }
  if (sel?.kind === 'stage') {
    const label = stageLabel(sel.key, project);
    return [
      { label: 'この段階の役目は？', text: `構成の「${label}」の段階は、物語全体の中で役目を果たせていますか。弱ければ強める案もください。` },
      { label: '前後とのつながり', text: `構成の「${label}」は、前後の段階と自然につながっていますか。` },
      ...base,
    ];
  }
  if (sel?.kind === 'finding') {
    const f = getFinding(sel.id);
    if (f) return [
      { label: '直し方の案', text: `診断書の所見「${f.title}」の直し方の案を、具体的に3つください。` },
      { label: 'ほんとうに直すべき？', text: `診断書の所見「${f.title}」は、この作品にとって直すべき問題ですか。意図として残してよい場合も教えてください。` },
      ...base,
    ];
  }
  if (sel?.kind === 'seedField' && isSeedKey(sel.key)) {
    const label = fieldOf(sel.key).label;
    return [
      { label: `「${label}」を強く`, text: `物語の種の「${label}」をもっと強くするには、どうすればいいですか。` },
      { label: 'ありがちな所', text: `物語の種の「${label}」で、ありがちになりそうな所を教えてください。` },
      ...base,
    ];
  }
  if (sel?.kind === 'paragraph') {
    return [
      { label: 'この段落の役目は？', text: 'あらすじで選んでいる段落は、全体の流れの中で役目を果たせていますか。' },
      { label: '前後とのつながり', text: 'あらすじで選んでいる段落は、前後の段落と自然につながっていますか。' },
      ...base,
    ];
  }
  return base;
}

/** AIに渡す「いまの作業」 */
export function describeSituation(station: Station | null, sel: StationSelection, project: Project | null, chapterTitle?: string): string {
  const lines: string[] = [];
  if (station) lines.push(`いまの駅：${station.label}（${station.description}）`);
  if (chapterTitle) lines.push(`開いている章：${chapterTitle}`);
  if (sel?.kind === 'character') lines.push(`選んでいる人物：${describeSelection(sel, project).replace(/^人物：/, '')}`);
  if (sel?.kind === 'text') lines.push(`選んでいる本文：\n${sel.text.slice(0, 600)}`);
  if (sel?.kind === 'chapter') {
    const c = project?.chapters.find(x => x.id === sel.id);
    if (c) lines.push(`選んでいる章：${describeSelection(sel, project)}\n概要：${c.summary || '（空）'}`);
  }
  if (sel?.kind === 'stage') {
    const v = (project?.plot as unknown as Record<string, unknown> | undefined)?.[sel.key];
    lines.push(`選んでいる構成の段階：${stageLabel(sel.key, project)}\n内容：${typeof v === 'string' && v.trim() ? v.slice(0, 600) : '（空）'}`);
  }
  if (sel?.kind === 'paragraph' && project) {
    const p = railOf(project)[sel.index];
    if (p) lines.push(`選んでいるあらすじの段落（${p.stage ? stageLabel(p.stage, project) : '段階未定'}）：\n${p.text.slice(0, 600) || '（空）'}`);
  }
  if (sel?.kind === 'finding') {
    const f = getFinding(sel.id);
    if (f) lines.push(`選んでいる診断書の所見：${f.title}（${f.source}）\n${f.body}${f.quote ? `\n引用：${f.quote}` : ''}`);
  }
  if (sel?.kind === 'seedField' && isSeedKey(sel.key)) {
    lines.push(`選んでいる物語の種の問い：${fieldOf(sel.key).label}\n内容：${seedValue(project?.plot, sel.key).trim().slice(0, 400) || '（空）'}`);
  }
  return lines.join('\n');
}

