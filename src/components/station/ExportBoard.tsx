/**
 * 新UIの書き出しの駅：見本つき書き出し。
 * - 行き先（投稿サイト・電子書籍・原稿ファイル・設定資料集）を選ぶ
 * - 整え方（一字下げ・空行・…と―・！？のあと・ルビ・見出し・縦中横）を変えると、見本がその場で変わり、変わる所に印が付く
 * - 投稿サイトは1話ずつ題と本文をコピーし、投稿済みの印で次の話が分かる。長い話は場面の区切りで分けて出せる
 * - 投稿の付属品（紹介文・キャッチコピー・タグ）はAIの案を点線で出す（押したときに1回だけ）
 * - 渡す前の点検（ルビの閉じ忘れ・用語集の読みのまま）を、AIなしで直せる
 * 整えるのは書き出す文字だけで、本文は点検で「直す」を押したときしか変えない。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, Sparkles } from 'lucide-react';
import type { Step } from '../../App';
import type { Project } from '../../types/project/project';
import { useProject } from '../../contexts/useProject';
import { useToast } from '../useToast';
import { generateEpub } from '../../services/epubService';
import { buildExportHtml } from '../../services/exportDocument';
import { exportFile } from '../../utils/mobileExportUtils';
import { sanitizeFileName } from '../../utils/securityUtils';
import { AIUsageDisclosurePanel } from '../export/AIUsageDisclosurePanel';
import {
  BOOK_PRESETS,
  BOOK_SECTIONS,
  BookPreset,
  DESTS,
  DEFAULT_PREFS,
  DestKey,
  Episode,
  ExportPrefs,
  FormatCounts,
  FormatPrefs,
  HeadingStyle,
  SITE_LABEL,
  episodesOf,
  epLabel,
  findBrokenRuby,
  findKanaVariants,
  fixBrokenRubyIn,
  formatFor,
  formatText,
  headingOf,
  unifyKana,
} from './exportModel';
import { EXPORT_SAMPLE_EVENT, copyText, markCopied, updateExportTemp, useExportTemp } from './exportStore';
import { useExportOps } from './useExportOps';
import { useExportAI } from './useExportAI';
import { useFindings } from './useReview';
import { counts as findingCounts } from './reviewModel';
import { RawLines, RichLine, RichParas, CostTag } from './ExportParts';
import { clearStationSelection, requestCompanion, setStationSelection, useStationSelection } from './selection';
import { openChapterInDraft, requestStep } from './stationModel';

const STATION_COLOR = '#b4532a';
const card = 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800';
const chip = 'px-2.5 py-1 rounded-full border text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ai-500';
const chipOff = 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';
const smallBtn = 'px-2 py-0.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40 whitespace-nowrap';
const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50';
const priBtn = 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold disabled:opacity-50';
const aiChip = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-ai-400 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700 disabled:opacity-60';

const fmtDate = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
const fmtDateTime = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

interface ExportBoardProps {
  onNavigateToStep?: (step: Step) => void;
}

/** 行き先ごとの種類の切り替え */
const subsOf = (p: ExportPrefs): { label: string; on: boolean; set: (x: ExportPrefs) => ExportPrefs }[] => {
  switch (p.dest) {
    case 'web': return (['narou', 'kakuyomu'] as const).map(site => ({ label: SITE_LABEL[site], on: p.web.site === site, set: x => ({ ...x, web: { ...x.web, site } }) }));
    case 'epub': return [true, false].map(vertical => ({ label: vertical ? '縦書き' : '横書き', on: p.epub.vertical === vertical, set: x => ({ ...x, epub: { ...x.epub, vertical } }) }));
    case 'text': return (['txt', 'md'] as const).map(ext => ({ label: `.${ext}`, on: p.text.ext === ext, set: x => ({ ...x, text: { ...x.text, ext } }) }));
    default: return (['full', 'set', 'draft'] as BookPreset[]).map(preset => ({ label: preset === 'full' ? '完全版' : preset === 'set' ? '設定のみ' : '本文のみ', on: p.book.preset === preset, set: x => ({ ...x, book: { ...x.book, preset, sec: BOOK_PRESETS[preset] } }) }));
  }
};

const subLabel = (p: ExportPrefs) => subsOf(p).find(s => s.on)?.label ?? '';

export const ExportBoard: React.FC<ExportBoardProps> = ({ onNavigateToStep }) => {
  const { currentProject } = useProject();
  const project = currentProject as Project;
  const { showSuccess, showError } = useToast();
  const ops = useExportOps();
  const { prefs, setPrefs } = ops;
  const temp = useExportTemp(project.id);
  const sel = useStationSelection();
  const { findings } = useFindings();
  const fixLeft = findingCounts(findings).fix;
  const kitRef = useRef<HTMLDivElement>(null);
  const sampleRef = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState(true);
  const [webView, setWebView] = useState<'form' | 'read'>('form');
  const [busyOut, setBusyOut] = useState(false);

  const withDraft = project.chapters.filter(c => c.draft?.trim());
  const [sampleId, setSampleId] = useState<string>(() => withDraft[0]?.id ?? project.chapters[0]?.id ?? '');
  const sampleIndex = Math.max(0, project.chapters.findIndex(c => c.id === sampleId));
  const sample = project.chapters[sampleIndex];

  useEffect(() => {
    const on = (e: Event) => { setSampleId((e as CustomEvent<string>).detail); requestAnimationFrame(() => sampleRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };
    window.addEventListener(EXPORT_SAMPLE_EVENT, on);
    return () => window.removeEventListener(EXPORT_SAMPLE_EVENT, on);
  }, []);

  // Esc で選択を外す
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || sel?.kind !== 'chapter') return;
      if ((e.target as HTMLElement | null)?.closest('textarea,input,select,[role="dialog"]')) return;
      clearStationSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel]);

  const selectChapter = (id: string) => { setSampleId(id); setStationSelection({ kind: 'chapter', id }); requestCompanion({ mode: 'sel' }); };

  // ---- 整えた結果（章ごと） ----
  const formatted = useMemo(() => new Map(project.chapters.map(ch => [ch.id, formatFor(prefs, ch.draft ?? '')])), [project.chapters, prefs]);
  const allTotal = useMemo(() => [...formatted.values()].reduce((a, f) => a + f.total, 0), [formatted]);
  const totalChars = withDraft.reduce((a, c) => a + Array.from((c.draft ?? '').replace(/\s/g, '')).length, 0);
  const episodes = useMemo(() => episodesOf(project, prefs.web.epmax, prefs.web.split), [project, prefs.web.epmax, prefs.web.split]);
  const posted = project.exportStation?.posted ?? {};
  const nextEp = episodes.find(e => !posted[e.key]);
  const postedN = episodes.filter(e => posted[e.key]).length;

  // ---- 書き出す ----
  const baseName = sanitizeFileName(project.title || 'novel');
  const textFile = () => {
    const pr = prefs.text;
    const md = pr.ext === 'md';
    const parts: string[] = [md ? `# ${project.title}` : project.title, ''];
    project.chapters.forEach((ch, i) => {
      if (!ch.draft?.trim()) return;
      const h = headingOf(ch, i, pr.heading);
      if (h) parts.push(md ? `## ${h}` : h, '');
      parts.push(formatText(ch.draft, pr, pr.ruby).text, '');
    });
    return parts.join('\n').trim() + '\n';
  };
  const save = async (what: string, run: () => Promise<{ success: boolean; method: string; error?: string }>) => {
    setBusyOut(true);
    try {
      const r = await run();
      if (r.success) { ops.addHistory(what); showSuccess(`${what}を書き出しました`); }
      else if (r.method !== 'cancelled') showError(r.error || '書き出しに失敗しました');
    } catch (e) {
      console.error('書き出しに失敗しました', e);
      showError('書き出しに失敗しました');
    } finally {
      setBusyOut(false);
    }
  };
  const doEpub = () => save(`電子書籍（EPUB）・${prefs.epub.vertical ? '縦書き' : '横書き'}`, async () => {
    const pr = prefs.epub;
    const copy: Project = {
      ...project,
      chapters: project.chapters.map((ch, i) => ({ ...ch, title: headingOf(ch, i, pr.heading), draft: ch.draft?.trim() ? formatText(ch.draft, pr, 'keep').text.replace(/[\uE000\uE001]/g, '') : '' })),
    };
    const data = generateEpub(copy, { vertical: pr.vertical, includeSynopsis: pr.synopsis, author: pr.author, tcy: pr.tcy, intro: pr.intro ? project.description : '' });
    return exportFile({ filename: `${baseName}.epub`, content: new Blob([new Uint8Array(data)], { type: 'application/epub+zip' }), mimeType: 'application/epub+zip', title: project.title, dialogTitle: 'EPUBを保存' });
  });
  const doText = () => save(`原稿ファイル・.${prefs.text.ext}`, () => exportFile({ filename: `${baseName}.${prefs.text.ext}`, content: textFile().replace(/[\uE000\uE001]/g, ''), mimeType: prefs.text.ext === 'md' ? 'text/markdown' : 'text/plain', title: project.title, dialogTitle: 'ファイルを保存' }));
  const doBook = () => save(`設定資料集（HTML）・${subLabel(prefs)}`, () => exportFile({ filename: `${baseName}_資料集.html`, content: buildExportHtml(project, prefs.book.sec), mimeType: 'text/html', title: project.title, dialogTitle: 'HTMLを保存' }));

  const copyEp = async (ep: Episode, part: 'title' | 'body') => {
    const ok = await copyText(part === 'title' ? ep.title : formatFor(prefs, ep.text).text);
    if (!ok) { showError('クリップボードにコピーできませんでした'); return; }
    const label = epLabel(ep);
    if (part === 'title') { showSuccess(`${label}の題をコピーしました`); return; }
    markCopied(project.id, ep.key);
    showSuccess(`${label}の本文をコピーしました（整え ${formatFor(prefs, ep.text).total}か所込み）。貼ったら「投稿済みにする」へ`);
  };

  // ---- 点検 ----
  const broken = useMemo(() => findBrokenRuby(project), [project]);
  const kana = useMemo(() => findKanaVariants(project), [project]);
  const empty = project.chapters.filter(c => !c.draft?.trim()).length;
  const longEps = prefs.dest === 'web' && !prefs.web.split ? episodes.filter(e => e.chars > prefs.web.epmax) : [];
  type Chk = { status: 'ok' | 'todo' | 'optional'; text: string; actions?: { label: string; run: () => void }[] };
  const checks: Chk[] = [];
  if (broken.length) {
    const fixable = broken.filter(b => b.fixable).length;
    const first = broken[0];
    checks.push({
      status: 'todo',
      text: `ルビの閉じ忘れが${broken.length}か所（第${first.chapterIndex + 1}章「${first.snippet}」${broken.length > 1 ? 'ほか' : ''}）`,
      actions: [
        { label: 'その章を見る', run: () => selectChapter(first.chapterId) },
        ...(fixable ? [{ label: `閉じる（${fixable}か所・AIなし）`, run: () => ops.fixDrafts(d => fixBrokenRubyIn(d), `ルビを${fixable}か所閉じました（執筆の駅の本文も直ります）`) }] : []),
        ...(fixable < broken.length ? [{ label: '執筆の駅で直す', run: () => openChapterInDraft(project.id, (broken.find(b => !b.fixable) ?? first).chapterId) }] : []),
      ],
    });
  } else if (withDraft.length) checks.push({ status: 'ok', text: 'ルビ・傍点の記法は閉じている' });
  if (kana.length) {
    const n = kana.reduce((a, k) => a + k.count, 0);
    const k0 = kana[0];
    checks.push({
      status: 'optional',
      text: `任意：用語集の語が読みのかなで書かれた所が${n}か所（第${k0.chapterIndex + 1}章「${k0.reading}」→「${k0.term}」${kana.length > 1 ? 'ほか' : ''}）`,
      actions: [
        { label: 'その章を見る', run: () => selectChapter(k0.chapterId) },
        { label: 'そろえる（AIなし）', run: () => ops.fixDrafts((d, id) => kana.filter(k => k.chapterId === id).reduce((acc, k) => unifyKana(acc, k.reading, k.term), d), `${n}か所を用語集の表記にそろえました`) },
      ],
    });
  }
  if (!withDraft.length) checks.push({ status: 'todo', text: '本文のある章がまだない', actions: [{ label: '執筆の駅へ', run: () => onNavigateToStep?.('draft') }] });
  else checks.push(empty ? { status: 'optional', text: `任意：本文のない章が${empty}章（書き出しでは飛ばします）` } : { status: 'ok', text: '本文のない章はない' });
  if (fixLeft) checks.push({ status: 'optional', text: `任意：診断書の要処置が${fixLeft}件残っている`, actions: [{ label: '分析の駅へ', run: () => requestStep('review') }] });
  if (prefs.dest === 'web') {
    if (longEps.length) checks.push({ status: 'optional', text: `任意：1話の目安（${prefs.web.epmax.toLocaleString()}字）を超える話が${longEps.length}話（${longEps.map(epLabel).join('・')}）`, actions: [{ label: '場面の区切りで分けて出す', run: () => setPrefs(x => ({ ...x, web: { ...x.web, split: true } })) }] });
    else checks.push({ status: 'ok', text: '1話の長さは目安の内' });
  }
  if (prefs.dest === 'web' || prefs.dest === 'epub') {
    checks.push(project.description?.trim() ? { status: 'ok', text: '紹介文がある' } : { status: 'optional', text: '任意：紹介文がない', actions: [{ label: '付属品へ', run: () => kitRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }] });
  }

  const history = project.exportStation?.history ?? [];
  const statusOf = (k: DestKey) => {
    if (k === 'web') return nextEp ? `次は${epLabel(nextEp)}` : episodes.length ? '全話を投稿済み' : '本文がまだない';
    const label = DESTS.find(d => d.key === k)!.label;
    const h = history.find(x => x.what.startsWith(label));
    return h ? `前回 ${fmtDate(h.at)}` : 'まだ出していない';
  };

  return (
    <div className="space-y-3 font-['Noto_Sans_JP']">
      {/* 看板 */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center justify-center w-8 h-8 rounded-lg text-white" style={{ background: STATION_COLOR }}><Download className="h-4 w-4" aria-hidden="true" /></span>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">書き出し</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">行き先を選び、見本で確かめてから渡す</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {prefs.dest === 'web' ? <>投稿 {postedN}/{episodes.length}話
            <span className="w-24 h-1.5 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden"><span className="block h-full" style={{ width: `${episodes.length ? (postedN / episodes.length) * 100 : 0}%`, background: STATION_COLOR }} /></span></>
            : <>全{project.chapters.length}章・{totalChars.toLocaleString()}字</>}
        </span>
      </div>

      {/* 前の駅から */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
        <span className="text-xs text-gray-500 dark:text-gray-400">前の駅から</span>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => onNavigateToStep?.('draft')}>全{project.chapters.length}章・本文 {totalChars.toLocaleString()}字</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => requestStep('review')}>診断書：要処置 {fixLeft}件</button>
        <button type="button" className={`${chip} ${chipOff}`} onClick={() => kitRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>紹介文（物語の種）{project.description?.trim() ? '' : '：なし'}</button>
      </div>

      {/* 行き先 */}
      <div role="radiogroup" aria-label="行き先" className="grid grid-cols-2 xl:grid-cols-4 gap-2">
        {DESTS.map(d => (
          <button
            key={d.key}
            type="button"
            role="radio"
            aria-checked={prefs.dest === d.key}
            onClick={() => setPrefs(x => ({ ...x, dest: d.key }))}
            className={`grid gap-0.5 text-left rounded-xl border px-3 py-2 ${prefs.dest === d.key ? 'border-[#b4532a] ring-1 ring-[#b4532a] bg-orange-50/60 dark:bg-gray-700' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
          >
            <b className="text-sm text-gray-900 dark:text-white">{d.label}</b>
            <span className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{d.desc}</span>
            <span className="text-[11px]" style={{ color: STATION_COLOR }}>{statusOf(d.key)}</span>
          </button>
        ))}
      </div>

      {/* 見本と整え方 */}
      <div ref={sampleRef} className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_17rem] gap-2.5 items-start scroll-mt-3">
        <section aria-label="見本" className={`${card} overflow-hidden`}>
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 border-b border-gray-200 dark:border-gray-700">
            <div className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden" role="radiogroup" aria-label="種類">
              {subsOf(prefs).map(s => (
                <button key={s.label} type="button" role="radio" aria-checked={s.on} onClick={() => setPrefs(s.set)} className={`px-3 py-1 text-xs ${s.on ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{s.label}</button>
              ))}
            </div>
            {prefs.dest !== 'book' && (
              <select aria-label="見本にする章" value={sampleId} onChange={e => setSampleId(e.target.value)} className="max-w-[16rem] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-xs">
                {project.chapters.map((c, i) => <option key={c.id} value={c.id}>第{i + 1}章 {c.title}{c.draft?.trim() ? '' : '（本文なし）'}</option>)}
              </select>
            )}
            {prefs.dest === 'web' && (
              <div className="inline-flex rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden" role="radiogroup" aria-label="見え方">
                {([['form', '貼り付ける文字'], ['read', '読者に見える形']] as const).map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={webView === v} onClick={() => setWebView(v)} className={`px-3 py-1 text-xs ${webView === v ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{l}</button>
                ))}
              </div>
            )}
            <span className="flex-1" />
            {prefs.dest !== 'book' && <label className="flex items-center gap-1 text-xs text-gray-500 cursor-pointer"><input type="checkbox" checked={marks} onChange={e => setMarks(e.target.checked)} />変わる所に印</label>}
          </div>
          <div className="bg-gray-100 dark:bg-gray-900 p-3 max-h-[36rem] overflow-auto">
            {prefs.dest === 'web' && sample && <WebSample project={project} prefs={prefs} chapterIndex={sampleIndex} view={webView} marks={marks} onCopy={part => { const ep = episodes.find(e => e.chapterId === sample.id); if (ep) void copyEp(ep, part); }} />}
            {prefs.dest === 'epub' && <EpubSample project={project} prefs={prefs} chapterId={sampleId} marks={marks} onPageChapter={setSampleId} />}
            {prefs.dest === 'text' && sample && <TextSample project={project} prefs={prefs} chapterIndex={sampleIndex} marks={marks} />}
            {prefs.dest === 'book' && <BookSample project={project} sec={prefs.book.sec} />}
          </div>
          {prefs.dest !== 'book' ? (
            <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-500">
              <span>この章で整えた所 <b className="text-gray-800 dark:text-gray-100">{formatted.get(sampleId)?.total ?? 0}</b>か所 ／ 全章で {allTotal}か所</span>
              <span className="flex-1" />
              <span>本文そのものは変わりません</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-500">
              <span>{BOOK_SECTIONS.filter(s => prefs.book.sec[s.key]).length}項目を1つのHTMLに（見本は書き出すものと同じ）</span>
            </div>
          )}
        </section>
        <FormatPanel prefs={prefs} setPrefs={setPrefs} counts={formatted.get(sampleId)?.counts} />
      </div>

      {/* 話の一覧 */}
      {prefs.dest === 'web' && (
        <section aria-label="話の一覧" className={`${card} overflow-x-auto`}>
          <div className="flex flex-wrap items-baseline gap-2 px-3 pt-2 pb-1">
            <b className="text-sm text-gray-900 dark:text-white">話の一覧</b>
            <span className="text-xs text-gray-500">投稿 {postedN}/{episodes.length}話{nextEp ? `・次は${epLabel(nextEp)}` : ''}・本文をコピーした話は「コピー済み」、投稿したら「投稿済みにする」</span>
            <label className="ml-auto flex items-center gap-1 text-xs text-gray-500 cursor-pointer">
              <input type="checkbox" checked={prefs.web.split} onChange={e => setPrefs(x => ({ ...x, web: { ...x.web, split: e.target.checked } }))} />
              目安を超える話を場面の区切り（◇など）で分けて出す
            </label>
          </div>
          {episodes.length ? (
            <table className="w-full min-w-[680px] text-xs">
              <thead><tr className="text-left text-gray-500 border-b border-gray-200 dark:border-gray-700">{['話', 'サブタイトル', '字数', '整え', '状態', ''].map(h => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {episodes.map(ep => {
                  const at = posted[ep.key];
                  const on = sel?.kind === 'chapter' && sel.id === ep.chapterId;
                  const isNext = nextEp?.key === ep.key;
                  return (
                    <tr key={ep.key} className={`border-b border-gray-100 dark:border-gray-700 ${on ? 'bg-ai-50 dark:bg-gray-700' : ''}`} style={isNext ? { boxShadow: `inset 3px 0 0 ${STATION_COLOR}` } : undefined}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{epLabel(ep)}</td>
                      <td className="px-2 py-1.5"><button type="button" className="text-left underline decoration-dotted underline-offset-2 text-gray-900 dark:text-gray-100" onClick={() => selectChapter(ep.chapterId)}>{ep.title}</button>
                        {!prefs.web.split && ep.chars > prefs.web.epmax && <span className="ml-1.5 rounded-full px-1.5 bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">長い</span>}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{ep.chars.toLocaleString()}字</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{formatFor(prefs, ep.text).total}か所</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {at ? <span className="rounded-full px-2 bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">投稿済み {fmtDate(at)}</span>
                          : temp.copied[ep.key] ? <span className="rounded-full px-2 bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">コピー済み</span>
                            : <span className="rounded-full px-2 bg-gray-100 text-gray-500 dark:bg-gray-700">まだ</span>}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap space-x-1">
                        <button type="button" className={smallBtn} onClick={() => void copyEp(ep, 'title')}>題をコピー</button>
                        <button type="button" className={smallBtn} onClick={() => void copyEp(ep, 'body')}>本文をコピー</button>
                        <button type="button" className={smallBtn} onClick={() => ops.setPosted(ep.key, !at, epLabel(ep))}>{at ? '取り消す' : '投稿済みにする'}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <p className="px-3 pb-3 text-sm text-gray-500">本文のある章がまだありません。</p>}
        </section>
      )}

      {/* 付属品 */}
      {(prefs.dest === 'web' || prefs.dest === 'epub') && <KitSection ref={kitRef} project={project} dest={prefs.dest} />}

      {/* 渡す前の点検と、出す */}
      <section aria-label="渡す前の点検" className="rounded-xl border border-sky-400 bg-sky-50/50 dark:bg-gray-800 p-3 space-y-2 text-sm">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">渡す前の点検</h2>
        <ul className="space-y-1">
          {checks.map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className={`w-4 text-center ${x.status === 'ok' ? 'text-emerald-600' : x.status === 'optional' ? 'text-gray-400' : 'text-red-600'}`} aria-hidden="true">{x.status === 'ok' ? '✓' : x.status === 'optional' ? '・' : '✗'}</span>
              <span className="text-gray-800 dark:text-gray-200">{x.text}</span>
              {x.actions?.map(a => <button key={a.label} type="button" onClick={a.run} className="px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs hover:bg-gray-50 dark:hover:bg-gray-700">{a.label}</button>)}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2 border-t border-sky-200 dark:border-gray-700 pt-2">
          {prefs.dest === 'web' && (nextEp ? (
            <>
              <span className="text-xs text-gray-600 dark:text-gray-300">次に投稿：<b>{epLabel(nextEp)}「{nextEp.title}」</b>・整え {formatFor(prefs, nextEp.text).total}か所込み</span>
              <span className="flex-1" />
              <button type="button" className={btn} onClick={() => void copyEp(nextEp, 'title')}><Copy className="h-4 w-4" aria-hidden="true" />題をコピー</button>
              <button type="button" className={priBtn} onClick={() => void copyEp(nextEp, 'body')}><Copy className="h-4 w-4" aria-hidden="true" />本文をコピー</button>
            </>
          ) : <span className="text-xs text-gray-600 dark:text-gray-300">{episodes.length ? '全話を投稿済みです' : '本文のある章がまだありません'}</span>)}
          {prefs.dest === 'epub' && (
            <>
              <span className="text-xs text-gray-600 dark:text-gray-300">{prefs.epub.intro && project.description?.trim() ? '紹介・' : ''}{prefs.epub.synopsis && project.synopsis?.trim() ? 'あらすじ・' : ''}目次・{withDraft.length}章 ／ {prefs.epub.vertical ? '縦書き・右開き' : '横書き・左開き'}</span>
              <span className="flex-1" />
              <button type="button" className={priBtn} disabled={busyOut || !withDraft.length} onClick={() => void doEpub()}>{busyOut ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}EPUBを作る<CostTag ai={false} light /></button>
            </>
          )}
          {prefs.dest === 'text' && (
            <>
              <span className="text-xs text-gray-600 dark:text-gray-300">{baseName}.{prefs.text.ext} ／ {withDraft.length}章・整え {allTotal}か所</span>
              <span className="flex-1" />
              <button type="button" className={btn} disabled={!withDraft.length} onClick={() => void copyText(textFile()).then(ok => (ok ? showSuccess('全章をコピーしました') : showError('クリップボードにコピーできませんでした')))}><Copy className="h-4 w-4" aria-hidden="true" />全部コピー</button>
              <button type="button" className={priBtn} disabled={busyOut || !withDraft.length} onClick={() => void doText()}>{busyOut ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}ファイルに保存</button>
            </>
          )}
          {prefs.dest === 'book' && (
            <>
              <span className="text-xs text-gray-600 dark:text-gray-300">{BOOK_SECTIONS.filter(s => prefs.book.sec[s.key]).length}項目 ／ {baseName}_資料集.html</span>
              <span className="flex-1" />
              <button type="button" className={priBtn} disabled={busyOut} onClick={() => void doBook()}>{busyOut ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}HTMLを保存</button>
            </>
          )}
        </div>
        {history.length > 0 && (
          <div className="text-xs space-y-0.5">
            <b className="text-gray-700 dark:text-gray-300">これまでの書き出し</b>
            {history.slice(0, 5).map(h => <div key={h.at} className="flex gap-3"><span className="w-20 text-gray-500">{fmtDateTime(h.at)}</span><span>{h.what}</span></div>)}
          </div>
        )}
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 整え方
// ---------------------------------------------------------------------------

const FormatPanel: React.FC<{ prefs: ExportPrefs; setPrefs: (fn: (p: ExportPrefs) => ExportPrefs) => void; counts?: FormatCounts }> = ({ prefs, setPrefs, counts }) => {
  const { dest } = prefs;
  const box = `${card} p-2.5 space-y-2.5 xl:sticky xl:top-2`;
  if (dest === 'book') {
    const sec = prefs.book.sec;
    return (
      <aside className={box} aria-label="入れる項目">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">入れる項目</h2>
        <div className="grid gap-1">
          {BOOK_SECTIONS.map(s => (
            <label key={s.key} className="flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={sec[s.key]} onChange={e => setPrefs(x => ({ ...x, book: { ...x.book, sec: { ...x.book.sec, [s.key]: e.target.checked } } }))} />{s.label}
            </label>
          ))}
          <label className="flex items-center gap-1.5 text-xs cursor-pointer mt-1"><input type="checkbox" checked={sec.htmlIncludeImages} onChange={e => setPrefs(x => ({ ...x, book: { ...x.book, sec: { ...x.book.sec, htmlIncludeImages: e.target.checked } } }))} />画像も入れる</label>
        </div>
      </aside>
    );
  }
  const f: FormatPrefs = dest === 'web' ? prefs.web : dest === 'epub' ? prefs.epub : prefs.text;
  const setF = (patch: Partial<FormatPrefs & Record<string, unknown>>) => setPrefs(x => ({ ...x, [dest]: { ...x[dest], ...patch } }) as ExportPrefs);
  const n = (k: keyof FormatCounts) => {
    const v = counts?.[k] ?? 0;
    return <span className={`ml-auto text-[11px] whitespace-nowrap ${v ? '' : 'text-gray-400'}`} style={v ? { color: STATION_COLOR } : undefined}>{v ? `この章で${v}か所` : '変わる所なし'}</span>;
  };
  const seg = <T extends string | boolean>(value: T, options: [T, string][], set: (v: T) => void) => (
    <div className="inline-flex flex-wrap rounded-full border border-gray-300 dark:border-gray-600 overflow-hidden">
      {options.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => set(v)} className={`px-2.5 py-0.5 text-xs whitespace-nowrap ${value === v ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>{l}</button>)}
    </div>
  );
  const yn = (v: boolean, set: (v: boolean) => void) => seg(v, [[true, 'する'], [false, 'しない']], set);
  const row = (label: React.ReactNode, control: React.ReactNode, why?: string) => (
    <div className="space-y-1">
      <div className="flex items-baseline gap-1.5 text-xs text-gray-800 dark:text-gray-200">{label}</div>
      {control}
      {why && <p className="text-[11px] leading-snug text-gray-500">{why}</p>}
    </div>
  );
  const destLabel = DESTS.find(d => d.key === dest)!.label;
  return (
    <aside className={box} aria-label="整え方">
      <h2 className="flex items-baseline text-sm font-bold text-gray-900 dark:text-white">整え方<span className="ml-auto text-[11px] font-normal text-gray-500">{destLabel}向け</span></h2>
      {row(<>段落の頭を一字下げる{n('indent')}</>, yn(f.indent, v => setF({ indent: v })), '「」や（）で始まる行と、下げてある行は下げません。')}
      {row(<>空行{n('blank')}</>, seg(f.blank, [['keep', 'そのまま'], ['each', '段落ごと'], ['tight', '1つに詰める']], v => setF({ blank: v })), dest === 'web' ? '段落ごと＝段落の間に空行を足す。スマホで読む人が多いなら。' : undefined)}
      {row(<>…と―を2つ組にそろえる{n('dots')}</>, yn(f.dots, v => setF({ dots: v })))}
      {row(<>！？のあとを一字空ける{n('bang')}</>, yn(f.bang, v => setF({ bang: v })), '」の直前と行の終わりは空けません。')}
      {dest === 'web' && (
        <>
          {row(<>ルビ・傍点{n('ruby')}</>, null, prefs.web.site === 'narou' ? 'なろうは傍点の記法がないため、1字ずつ「・」のルビに変えます。' : 'カクヨムはアプリと同じ記法なので、そのまま貼れます。')}
          {row('1話の目安', (
            <label className="flex items-center gap-1.5 text-xs">
              <input type="number" min={500} step={500} value={prefs.web.epmax} onChange={e => setF({ epmax: Math.max(500, Number(e.target.value) || DEFAULT_PREFS.web.epmax) })} className="w-24 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-0.5 text-xs" aria-label="1話の目安の字数" />字まで
            </label>
          ), '超える話に「長い」の印。場面の区切りで2話に分けて出せます。')}
        </>
      )}
      {dest === 'text' && row(<>ルビ・傍点{n('ruby')}</>, seg(prefs.text.ruby, [['keep', '記法のまま'], ['plain', '親文字だけ'], ['paren', 'かっこ書き']], v => setF({ ruby: v })))}
      {dest !== 'web' && row('章の見出し', seg<HeadingStyle>(dest === 'epub' ? prefs.epub.heading : prefs.text.heading, [['num', '第1章　題'], ['title', '題だけ'], ...(dest === 'text' ? [['none', 'なし'] as [HeadingStyle, string]] : [])], v => setF({ heading: v })))}
      {dest === 'epub' && (
        <>
          {row('ルビ・傍点', null, 'ルビとして組みます（記法は見えません）。')}
          {prefs.epub.vertical && row(<>2桁までの数字を縦に組む{n('tcy')}</>, yn(prefs.epub.tcy, v => setF({ tcy: v })), '「12時」の12を1字分に収めます（縦中横）。')}
          {row('著者名', <input type="text" value={prefs.epub.author} onChange={e => setF({ author: e.target.value })} placeholder="扉と本の情報に入ります" className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-xs" />)}
          <label className="flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" checked={prefs.epub.intro} onChange={e => setF({ intro: e.target.checked })} />紹介文のページを入れる</label>
          <label className="flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" checked={prefs.epub.synopsis} onChange={e => setF({ synopsis: e.target.checked })} />あらすじのページを入れる</label>
        </>
      )}
      <button type="button" className="text-[11px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 underline" onClick={() => setPrefs(x => ({ ...x, [dest]: { ...DEFAULT_PREFS[dest], ...(dest === 'web' ? { site: x.web.site } : dest === 'epub' ? { vertical: x.epub.vertical, author: x.epub.author } : { ext: x.text.ext }) } }) as ExportPrefs)}>{destLabel}の決まった整え方に戻す</button>
    </aside>
  );
};

// ---------------------------------------------------------------------------
// 見本
// ---------------------------------------------------------------------------

const WebSample: React.FC<{ project: Project; prefs: ExportPrefs; chapterIndex: number; view: 'form' | 'read'; marks: boolean; onCopy: (part: 'title' | 'body') => void }> = ({ project, prefs, chapterIndex, view, marks, onCopy }) => {
  const ch = project.chapters[chapterIndex];
  const f = formatFor(prefs, ch.draft ?? '');
  const title = ch.title?.trim() || `第${chapterIndex + 1}章`;
  if (!ch.draft?.trim()) return <p className="text-sm text-gray-500">この章は本文がまだありません（投稿の話には入りません）。</p>;
  if (view === 'read') {
    return (
      <div className="mx-auto max-w-[38rem] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-6 py-5 font-['Noto_Serif_JP'] text-[16px] leading-[2]">
        <h2 className="mb-3 text-center text-[17px] font-bold">{title}</h2>
        <RichParas text={f.text} marks={marks} />
      </div>
    );
  }
  const site = prefs.web.site;
  return (
    <div className="mx-auto max-w-[40rem] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      <div className="px-3 py-1.5 text-[11px] text-white" style={{ background: site === 'narou' ? '#3c6e8f' : '#2c6fbb' }}>{SITE_LABEL[site]}・投稿フォームの見本（実際の画面とは違います）</div>
      <div className="grid gap-1 px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2 text-[11px] text-gray-500">サブタイトル欄<button type="button" className={`${smallBtn} ml-auto`} onClick={() => onCopy('title')}>題をコピー</button></div>
        <div className="rounded border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-1 text-sm">{title}</div>
      </div>
      <div className="grid gap-1 px-3 py-2">
        <div className="flex items-center gap-2 text-[11px] text-gray-500">本文欄<span>{site === 'narou' ? '傍点は「・」のルビに変えて貼ります' : 'ルビ・傍点の記法はそのまま使えます'}</span><button type="button" className={`${smallBtn} ml-auto`} onClick={() => onCopy('body')}>本文をコピー</button></div>
        <div className="rounded border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2.5 py-2 font-['Noto_Serif_JP'] text-sm leading-[1.9] whitespace-pre-wrap break-words"><RawLines text={f.text} marks={marks} /></div>
      </div>
    </div>
  );
};

const TextSample: React.FC<{ project: Project; prefs: ExportPrefs; chapterIndex: number; marks: boolean }> = ({ project, prefs, chapterIndex, marks }) => {
  const pr = prefs.text;
  const ch = project.chapters[chapterIndex];
  const h = headingOf(ch, chapterIndex, pr.heading);
  const f = formatText(ch.draft ?? '', pr, pr.ruby);
  const md = pr.ext === 'md';
  const first = project.chapters.findIndex(c => c.draft?.trim()) === chapterIndex;
  return (
    <div className="mx-auto max-w-[42rem] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      <div className="flex gap-3 px-2.5 py-1 text-[11px] text-gray-500 border-b border-gray-200 dark:border-gray-700"><span>{sanitizeFileName(project.title || 'novel')}.{pr.ext}</span><span>UTF-8・第{chapterIndex + 1}章のあたり</span></div>
      <pre className="m-0 px-3.5 py-3 text-[13px] leading-[1.85] whitespace-pre-wrap break-words font-mono">
        {first && <>{md ? `# ${project.title}` : project.title}{'\n\n'}</>}
        {!first && <span className="text-gray-400">{'（前の章が続きます）\n\n'}</span>}
        {h && <>{md ? `## ${h}` : h}{'\n\n'}</>}
        {ch.draft?.trim() ? <RawLines text={f.text} marks={marks} /> : <span className="text-gray-400">（この章は本文がないので飛ばします）</span>}
      </pre>
    </div>
  );
};

interface BookPage { name: string; chapterId?: string; heading?: string; lines: string[]; center?: boolean }

/** 本文の行を、1ページに収まるくらいずつに分ける（見本なので目安） */
function paginate(lines: string[], perLine = 24, perPage = 15, firstPageUsed = 0): string[][] {
  const pages: string[][] = [];
  let cur: string[] = [];
  let used = firstPageUsed;
  for (const l of lines) {
    const cols = Math.max(1, Math.ceil(Array.from(l.replace(/[\uE000\uE001]/g, '')).length / perLine));
    if (used + cols > perPage && cur.length) { pages.push(cur); cur = []; used = 0; }
    cur.push(l);
    used += cols;
  }
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

const EpubSample: React.FC<{ project: Project; prefs: ExportPrefs; chapterId: string; marks: boolean; onPageChapter: (id: string) => void }> = ({ project, prefs, chapterId, marks, onPageChapter }) => {
  const pr = prefs.epub;
  const tcy = pr.vertical && pr.tcy;
  const pages = useMemo<BookPage[]>(() => {
    const out: BookPage[] = [{ name: '扉', lines: [project.title || '無題', '', pr.author || '（著者名）'], center: true }];
    const plain = (s: string) => formatText(s, pr, 'keep').text;
    if (pr.intro && project.description?.trim()) paginate(plain(project.description).split('\n'), 24, 15, 2).forEach((ls, i) => out.push({ name: '紹介', heading: i ? undefined : '紹介', lines: ls }));
    if (pr.synopsis && project.synopsis?.trim()) paginate(plain(project.synopsis).split('\n'), 24, 15, 2).forEach((ls, i) => out.push({ name: 'あらすじ', heading: i ? undefined : 'あらすじ', lines: ls }));
    const toc = project.chapters.map((c, i) => (c.draft?.trim() ? headingOf(c, i, pr.heading) : '')).filter(Boolean);
    paginate(toc, 24, 15, 2).forEach((ls, i) => out.push({ name: '目次', heading: i ? undefined : '目次', lines: ls }));
    project.chapters.forEach((c, i) => {
      if (!c.draft?.trim()) return;
      const ps = paginate(formatText(c.draft, pr, 'keep', { tcy }).text.split('\n'), 24, 15, 2);
      ps.forEach((ls, k) => out.push({ name: `第${i + 1}章${ps.length > 1 ? `（${k + 1}/${ps.length}）` : ''}`, chapterId: c.id, heading: k ? undefined : headingOf(c, i, pr.heading), lines: ls }));
    });
    return out;
  }, [project, pr, tcy]);
  const [page, setPage] = useState(0);
  // 章を選び直したら、その章の最初のページへ
  useEffect(() => {
    const at = pages.findIndex(p => p.chapterId === chapterId);
    if (at >= 0) setPage(cur => (pages[cur]?.chapterId === chapterId ? cur : at));
  }, [chapterId, pages]);
  const i = Math.min(page, pages.length - 1);
  const p = pages[i];
  const go = (d: number) => {
    const n = Math.max(0, Math.min(pages.length - 1, i + d));
    setPage(n);
    const cid = pages[n]?.chapterId;
    if (cid && cid !== chapterId) onPageChapter(cid);
  };
  const next = <button type="button" aria-label="次のページ" disabled={i >= pages.length - 1} onClick={() => go(1)} className="w-10 h-10 shrink-0 rounded-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 disabled:opacity-40">{pr.vertical ? '◀' : '▶'}</button>;
  const prev = <button type="button" aria-label="前のページ" disabled={i <= 0} onClick={() => go(-1)} className="w-10 h-10 shrink-0 rounded-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 disabled:opacity-40">{pr.vertical ? '▶' : '◀'}</button>;
  const pageBox = (
    <div>
      <div
        className="mx-auto overflow-hidden rounded border border-amber-200 dark:border-gray-600 bg-[#fffdf6] dark:bg-[#1c1b17] shadow-md font-['Noto_Serif_JP'] text-[15px] leading-[1.85] text-gray-900 dark:text-gray-100"
        style={pr.vertical ? { writingMode: 'vertical-rl', width: 'min(100%, 30rem)', height: '27rem', padding: '1.6rem 1.4rem' } : { width: 'min(100%, 26rem)', height: '32rem', padding: '1.6rem 1.4rem' }}
      >
        {p.center ? (
          <div className="h-full w-full flex flex-col items-center justify-center gap-4">
            <b className="text-2xl">{p.lines[0]}</b><span>{p.lines[2]}</span>
          </div>
        ) : (
          <>
            {p.heading && <h2 className="m-0 text-lg font-bold" style={pr.vertical ? { marginLeft: '1.4em' } : { marginBottom: '1em' }}><RichLine line={p.heading} marks={false} tcy={tcy} /></h2>}
            {p.lines.map((l, k) => <p key={k} className="m-0 whitespace-pre-wrap" style={{ minInlineSize: '1em' }}>{l === '\uE000\uE001' ? null : <RichLine line={l} marks={marks} tcy={tcy} />}</p>)}
          </>
        )}
      </div>
      <p className="mt-1.5 text-center text-[11px] text-gray-500">{i + 1} / {pages.length}ページ（{p.name}）・ページの分かれ目は目安で、読書アプリの文字の大きさで変わります</p>
    </div>
  );
  return <div className="flex items-center justify-center gap-2">{pr.vertical ? <>{next}{pageBox}{prev}</> : <>{prev}{pageBox}{next}</>}</div>;
};

const BookSample: React.FC<{ project: Project; sec: ExportPrefs['book']['sec'] }> = ({ project, sec }) => {
  const html = useMemo(() => buildExportHtml(project, sec), [project, sec]);
  return <iframe title="設定資料集の見本" sandbox="" srcDoc={html} className="w-full h-[34rem] rounded-md border border-gray-200 dark:border-gray-700 bg-white" />;
};

// ---------------------------------------------------------------------------
// 付属品（紹介文・キャッチコピー・タグ・AI利用の申告）
// ---------------------------------------------------------------------------

const KitSection = React.forwardRef<HTMLDivElement, { project: Project; dest: DestKey }>(({ project, dest }, ref) => {
  const ai = useExportAI();
  const ops = useExportOps();
  const temp = useExportTemp(project.id);
  const st = project.exportStation ?? {};
  const tags = st.tags ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  const [newTag, setNewTag] = useState('');
  const [introMax, setIntroMax] = useState(200);
  const clear = (k: 'intro' | 'catchCopy' | 'tags') => updateExportTemp(project.id, prev => ({ ...prev, [k]: null }));

  const takes = (k: 'intro' | 'catchCopy', take: (t: string) => void) => temp[k] && (
    <div className="grid gap-1.5 mt-1.5">
      {temp[k]!.map((x, i) => (
        <div key={i} className="rounded-lg border-[1.5px] border-dashed border-ai-400 bg-ai-50/40 dark:bg-gray-900/40 px-2.5 py-1.5 space-y-1">
          <p className="m-0 font-['Noto_Serif_JP'] text-[13px] leading-relaxed whitespace-pre-wrap">{x.text}</p>
          <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
            <span>{x.note}・{Array.from(x.text).length}字</span>
            <button type="button" className={`${smallBtn} ml-auto`} onClick={() => { take(x.text); clear(k); }}>これにする</button>
            <button type="button" className={smallBtn} onClick={() => updateExportTemp(project.id, prev => { const l = (prev[k] ?? []).filter((_, j) => j !== i); return { ...prev, [k]: l.length ? l : null }; })}>見送る</button>
          </div>
        </div>
      ))}
    </div>
  );
  const busyLabel = (on: boolean, idle: string) => (on ? <><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />考えています…</> : <><Sparkles className="h-3 w-3" aria-hidden="true" />{idle}</>);
  const row = (label: string, sub: string, body: React.ReactNode) => (
    <div className="grid grid-cols-1 md:grid-cols-[8rem_minmax(0,1fr)] gap-2 border-t border-gray-200 dark:border-gray-700 pt-2">
      <div className="text-xs font-bold text-gray-900 dark:text-white">{label}<span className="block font-normal text-[11px] text-gray-500">{sub}</span></div>
      <div>{body}</div>
    </div>
  );
  const editBox = (key: string, value: string, onSave: (v: string) => void, rows = 4) => (editing === key ? (
    <EditBox value={value} rows={rows} onSave={v => { onSave(v); setEditing(null); }} onCancel={() => setEditing(null)} />
  ) : null);

  return (
    <section ref={ref} aria-label="付属品" className={`${card} p-3 space-y-2 scroll-mt-3`}>
      <h2 className="text-sm font-bold text-gray-900 dark:text-white">{dest === 'web' ? '投稿の付属品' : '本の付属品'}<span className="ml-2 text-xs font-normal text-gray-500">AIの案は点線で出るだけで、「これにする」まで今の文は変わりません</span></h2>
      {row('紹介文', `${Array.from(project.description ?? '').length}字・物語の種の「概要」と同じ`, (
        <>
          {editing === 'intro' ? editBox('intro', project.description ?? '', v => ops.setDescription(v, '紹介文を直しました'), 5)
            : <p className={`m-0 whitespace-pre-wrap ${project.description?.trim() ? "font-['Noto_Serif_JP'] text-[13px] leading-relaxed" : 'text-xs text-gray-400'}`}>{project.description?.trim() || 'まだありません'}</p>}
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            {editing !== 'intro' && <button type="button" className={smallBtn} onClick={() => setEditing('intro')}>書き直す</button>}
            <button type="button" className={aiChip} disabled={ai.busy('intro')} onClick={() => void ai.intro(introMax)} title="押したときに1回だけAIを使います">{busyLabel(ai.busy('intro'), 'あらすじから紹介文を3案')}<CostTag ai label="AI 1回" /></button>
            <label className="flex items-center gap-1 text-[11px] text-gray-500">
              <input type="number" min={50} step={50} value={introMax} onChange={e => setIntroMax(Math.max(50, Number(e.target.value) || 200))} className="w-16 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-1 py-0.5" aria-label="紹介文の字数" />字まで
            </label>
          </div>
          {takes('intro', t => ops.setDescription(t, '紹介文を入れ替えました（物語の種の「概要」も変わります）'))}
        </>
      ))}
      {row('キャッチコピー', '任意・一行', (
        <>
          {editing === 'catch' ? editBox('catch', st.catchCopy ?? '', v => ops.setCatchCopy(v, 'キャッチコピーを直しました'), 2)
            : <p className={`m-0 ${st.catchCopy?.trim() ? "font-['Noto_Serif_JP'] text-[13px]" : 'text-xs text-gray-400'}`}>{st.catchCopy?.trim() || 'まだありません'}</p>}
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            {editing !== 'catch' && <button type="button" className={smallBtn} onClick={() => setEditing('catch')}>{st.catchCopy?.trim() ? '書き直す' : '書く'}</button>}
            {st.catchCopy?.trim() && <button type="button" className={smallBtn} onClick={() => void copyText(st.catchCopy ?? '')}>コピー</button>}
            <button type="button" className={aiChip} disabled={ai.busy('catch')} onClick={() => void ai.catchCopy()} title="押したときに1回だけAIを使います">{busyLabel(ai.busy('catch'), 'キャッチコピーを3案')}<CostTag ai label="AI 1回" /></button>
          </div>
          {takes('catchCopy', t => ops.setCatchCopy(t, 'キャッチコピーを決めました'))}
        </>
      ))}
      {dest === 'web' && row('タグ', `${tags.length}つ`, (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map(t => <button key={t} type="button" title="外す" className={`${chip} ${chipOff}`} onClick={() => ops.setTags(tags.filter(x => x !== t), `タグ「${t}」を外しました`)}>#{t} ×</button>)}
            <form className="inline-flex items-center gap-1" onSubmit={e => { e.preventDefault(); const t = newTag.replace(/^#/, '').trim(); if (t && !tags.includes(t)) ops.setTags([...tags, t], `タグ「${t}」を加えました`); setNewTag(''); }}>
              <input value={newTag} onChange={e => setNewTag(e.target.value)} placeholder="タグを足す" aria-label="タグを足す" className="w-24 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-0.5 text-xs" />
            </form>
            {tags.length > 0 && <button type="button" className={smallBtn} onClick={() => void copyText(tags.join(' '))}>スペース区切りでコピー</button>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            <button type="button" className={aiChip} disabled={ai.busy('tags')} onClick={() => void ai.tags()} title="押したときに1回だけAIを使います">{busyLabel(ai.busy('tags'), 'タグの候補を出す')}<CostTag ai label="AI 1回" /></button>
          </div>
          {temp.tags && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {temp.tags.map((t, i) => (
                <button key={t.tag} type="button" aria-pressed={t.on} onClick={() => updateExportTemp(project.id, prev => ({ ...prev, tags: (prev.tags ?? []).map((x, j) => (j === i ? { ...x, on: !x.on } : x)) }))} className={`${chip} ${t.on ? 'bg-ai-600 text-white border-ai-600' : 'border-dashed border-ai-400 text-ai-700 dark:text-ai-300'}`}>
                  {t.on && <Check className="inline h-3 w-3 mr-0.5" aria-hidden="true" />}#{t.tag}
                </button>
              ))}
              <button type="button" className={`${smallBtn} !bg-ai-700 !text-white !border-ai-700`} disabled={!temp.tags.some(t => t.on)} onClick={() => { const add = temp.tags!.filter(t => t.on).map(t => t.tag); ops.setTags([...new Set([...tags, ...add])], `タグを${add.length}つ加えました`); clear('tags'); }}>選んだ{temp.tags.filter(t => t.on).length}つを加える</button>
              <button type="button" className={smallBtn} onClick={() => clear('tags')}>見送る</button>
            </div>
          )}
        </>
      ))}
      {dest === 'web' && <AIUsageDisclosurePanel />}
    </section>
  );
});
KitSection.displayName = 'KitSection';

const EditBox: React.FC<{ value: string; rows: number; onSave: (v: string) => void; onCancel: () => void }> = ({ value, rows, onSave, onCancel }) => {
  const [v, setV] = useState(value);
  return (
    <div className="space-y-1">
      <textarea autoFocus rows={rows} value={v} onChange={e => setV(e.target.value)} className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 font-['Noto_Serif_JP'] text-[13px] leading-relaxed" />
      <div className="flex gap-1.5">
        <button type="button" className={`${smallBtn} !bg-ai-700 !text-white !border-ai-700`} onClick={() => onSave(v.trim())}>決める</button>
        <button type="button" className={smallBtn} onClick={onCancel}>やめる</button>
        <span className="text-[11px] text-gray-500">{Array.from(v).length}字</span>
      </div>
    </div>
  );
};

/** 作品が開いていないときは何も出さない入口 */
export const ExportStation: React.FC<ExportBoardProps> = props => {
  const { currentProject } = useProject();
  return currentProject ? <ExportBoard key={currentProject.id} {...props} /> : null;
};

