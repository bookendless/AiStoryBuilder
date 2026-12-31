/**
 * 相棒パネル「次の一手」の下に出す、AIの返事を読み取れなかった記録。
 * 記録があるときだけ出す。コピーして貼ってもらえば、どこで何が返ってきたかが分かる。
 */
import React, { useState } from 'react';
import { clearReadFailures, readFailureReport, useReadFailures } from './aiReadLog';

export const ReadFailureBox: React.FC = () => {
  const list = useReadFailures();
  const [copied, setCopied] = useState(false);
  if (!list.length) return null;
  const btn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700';
  return (
    <section aria-label="読み取れなかったAIの返事" className="mx-3 mb-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-gray-900 p-2.5 space-y-1.5 text-xs font-['Noto_Sans_JP']">
      <b className="block text-gray-900 dark:text-white">読み取れなかったAIの返事 {list.length}件</b>
      <ul className="space-y-0.5 text-gray-600 dark:text-gray-300">
        {list.slice(0, 3).map(f => <li key={f.at} className="truncate">{new Date(f.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} {f.where}</li>)}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btn} onClick={() => { void navigator.clipboard?.writeText(readFailureReport(list)).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'コピーしました' : 'まとめてコピー'}</button>
        <button type="button" className={btn} onClick={() => { clearReadFailures(); setCopied(false); }}>記録を消す</button>
      </div>
      <p className="text-[11px] text-gray-500">AIは使いません。この記録は、このブラウザにだけ残ります（最新10件）。</p>
    </section>
  );
};
