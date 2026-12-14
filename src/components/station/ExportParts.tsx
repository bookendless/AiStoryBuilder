/**
 * 書き出しの駅の見本の部品。整えた文字を、変わった所に印を付けて見せる。
 * - RawLines：投稿フォームや原稿ファイルに入る文字そのもの（記法も見える）
 * - RichLines：読者に見える形（ルビ・傍点を組む。縦書きなら数字を縦中横に）
 */
import React from 'react';
import { TCY_PATTERN, markSegments, richSegments } from './exportModel';

const markCls = 'bg-yellow-200/80 dark:bg-yellow-700/50 rounded-sm text-inherit';

export const RawLines: React.FC<{ text: string; marks: boolean }> = ({ text, marks }) => (
  <>
    {markSegments(text).map((s, i) => {
      if (!s.mark) return <React.Fragment key={i}>{s.text}</React.Fragment>;
      if (!s.text) return marks ? <mark key={i} className="inline-block px-1 text-[10px] text-gray-500 bg-yellow-100 dark:bg-yellow-900/40 rounded-sm">↵ 空行</mark> : null;
      return marks ? <mark key={i} className={markCls}>{s.text}</mark> : <React.Fragment key={i}>{s.text}</React.Fragment>;
    })}
  </>
);

const withTcy = (text: string, tcy: boolean, key: string): React.ReactNode => {
  if (!tcy) return text;
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TCY_PATTERN)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<span key={`${key}-${at}`} style={{ textCombineUpright: 'all' }}>{m[0]}</span>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
};

/** 1行を組む */
export const RichLine: React.FC<{ line: string; marks: boolean; tcy?: boolean }> = ({ line, marks, tcy = false }) => (
  <>
    {richSegments(line).map(({ seg, mark }, i) => {
      const key = String(i);
      const node = seg.type === 'ruby'
        ? <ruby>{withTcy(seg.base, tcy, key)}<rt className="text-[0.5em]">{seg.ruby}</rt></ruby>
        : seg.type === 'emphasis'
          ? <em className="not-italic" style={{ textEmphasis: 'filled sesame', WebkitTextEmphasis: 'filled sesame' } as React.CSSProperties}>{seg.content}</em>
          : withTcy(seg.content, tcy, key);
      return mark && marks ? <mark key={key} className={markCls}>{node}</mark> : <React.Fragment key={key}>{node}</React.Fragment>;
    })}
  </>
);

/** 段落ごとに組む（空行は空の段落） */
export const RichParas: React.FC<{ text: string; marks: boolean; tcy?: boolean }> = ({ text, marks, tcy }) => (
  <>
    {text.split('\n').map((l, i) => (
      <p key={i} className="m-0 whitespace-pre-wrap" style={{ minBlockSize: '1em' }}>
        {l === '\uE000\uE001' ? null : <RichLine line={l} marks={marks} tcy={tcy} />}
      </p>
    ))}
  </>
);

export const CostTag: React.FC<{ ai: boolean; label?: string; light?: boolean }> = ({ ai, label, light }) => (
  <span className={`ml-1 inline-block rounded-full border px-1.5 text-[10px] leading-4 whitespace-nowrap ${light ? 'border-white/60 text-white' : ai ? 'border-ai-400 text-ai-700 dark:text-ai-300' : 'border-gray-300 dark:border-gray-600 text-gray-500'}`}>{label ?? (ai ? 'AI' : 'AIなし')}</span>
);
