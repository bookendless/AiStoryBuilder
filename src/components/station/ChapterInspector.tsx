import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useProject } from '../../contexts/useProject';
import type { Chapter } from '../../types/project/chapter';
import { boardStages, stageOf, NO_STAGE, resolveCast } from './chapterBoardModel';
import { sendChapterCommand } from './chapterCommands';
import { clearStationSelection } from './selection';
import { isSummaryStale } from '../../services/summary/freshness';

type TextKey = 'title' | 'summary' | 'setting' | 'mood' | 'knowledge' | 'foreshadowing';

const input =
  'w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/40 px-2 py-1.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-ai-500';
const small =
  'px-2.5 py-1 rounded-md border border-gray-300 dark:border-gray-600 text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed';
const aiBtn =
  'px-2.5 py-1 rounded-full border border-ai-400 text-ai-700 dark:text-ai-300 text-xs hover:bg-ai-50 dark:hover:bg-gray-700';

/** 相棒パネル「選択中」の章。書いた内容は欄を離れたときに章へ入る（履歴も残る） */
export const ChapterInspector: React.FC<{ chapterId: string; onAskAi: (text: string) => void }> = ({ chapterId, onAskAi }) => {
  const { currentProject } = useProject();
  const index = currentProject?.chapters.findIndex(c => c.id === chapterId) ?? -1;
  const ch = index >= 0 ? currentProject!.chapters[index] : undefined;
  const [form, setForm] = useState<Record<TextKey, string>>({ title: '', summary: '', setting: '', mood: '', knowledge: '', foreshadowing: '' });
  const [events, setEvents] = useState('');
  const [minorInput, setMinorInput] = useState('');

  // 章が替わったとき、または外で書き換えられたときに欄を合わせる
  const sig = ch ? JSON.stringify([ch.id, ch.title, ch.summary, ch.setting, ch.mood, ch.knowledge, ch.foreshadowing, ch.keyEvents]) : '';
  useEffect(() => {
    if (!ch) return;
    setForm({
      title: ch.title ?? '',
      summary: ch.summary ?? '',
      setting: ch.setting ?? '',
      mood: ch.mood ?? '',
      knowledge: ch.knowledge ?? '',
      foreshadowing: ch.foreshadowing ?? '',
    });
    setEvents((ch.keyEvents ?? []).join('\n'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  // 章が消えたら選択も外す
  const missing = !!currentProject && !ch;
  useEffect(() => {
    if (missing) clearStationSelection();
  }, [missing]);

  if (!currentProject || !ch) {
    return <p className="p-4 text-sm text-gray-500">この章は見つかりません（削除された可能性があります）。</p>;
  }

  const stages = boardStages(currentProject);
  const stage = stageOf(ch, stages);
  const prev = currentProject.chapters[index - 1];
  const next = currentProject.chapters[index + 1];
  const canUp = !!prev && stageOf(prev, stages) === stage;
  const canDown = !!next && stageOf(next, stages) === stage;
  const hasDraft = !!ch.draft?.trim();
  const stale = isSummaryStale(ch);

  const commit = (key: TextKey) => {
    const value = key === 'title' ? form.title.trim() : form[key];
    if (key === 'title' && !value) {
      setForm(f => ({ ...f, title: ch.title }));
      return;
    }
    if ((ch[key] ?? '') === value) return;
    sendChapterCommand({ action: 'update', id: ch.id, patch: { [key]: value } as Partial<Chapter> });
  };
  const commitEvents = () => {
    const list = events.split('\n').map(s => s.trim()).filter(Boolean);
    if (JSON.stringify(list) === JSON.stringify(ch.keyEvents ?? [])) return;
    sendChapterCommand({ action: 'update', id: ch.id, patch: { keyEvents: list } });
  };
  // 章の人物は名前で入っていることもあるので、作品の人物に結びつけてから見る
  const cast = resolveCast(currentProject, ch.characters);
  const minors = cast.filter(c => !c.character).map(c => c.entry).filter(e => e.trim());
  const setCast = (next: string[]) => sendChapterCommand({ action: 'update', id: ch.id, patch: { characters: next } });
  const toggleCast = (id: string) => {
    const cur = ch.characters ?? [];
    const on = cast.some(c => c.character?.id === id);
    // 外すときは、名前で入っていた分もまとめて外す。付けるときはIDで入れる
    setCast(on ? cur.filter(e => !cast.some(c => c.entry === e && c.character?.id === id)) : [...cur, id]);
  };
  const addMinor = () => {
    const name = minorInput.trim();
    setMinorInput('');
    if (!name) return;
    const hit = resolveCast(currentProject, [name])[0].character;
    if (hit) { if (!cast.some(c => c.character?.id === hit.id)) setCast([...(ch.characters ?? []), hit.id]); return; }
    if (!minors.includes(name)) setCast([...(ch.characters ?? []), name]);
  };
  const field = (key: TextKey, label: string, multi = false, placeholder = '') => (
    <label className="block space-y-1">
      <span className="text-xs text-gray-500 dark:text-gray-400">{label}</span>
      {multi ? (
        <textarea
          value={form[key]}
          onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
          onBlur={() => commit(key)}
          rows={3}
          placeholder={placeholder}
          className={`${input} resize-y`}
        />
      ) : (
        <input
          value={form[key]}
          onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
          onBlur={() => commit(key)}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          placeholder={placeholder}
          className={input}
        />
      )}
    </label>
  );

  const fsPoints = (currentProject.foreshadowings ?? []).flatMap(f => [
    ...f.points.filter(p => p.chapterId === ch.id).map(p => ({ id: `${f.id}:${p.type}`, label: `${p.type === 'plant' ? '置く' : p.type === 'hint' ? 'ほのめかす' : '回収'}：${f.title}` })),
    ...(f.plannedPayoffChapterId === ch.id && !f.points.some(p => p.type === 'payoff') ? [{ id: `${f.id}:plan`, label: `回収予定：${f.title}` }] : []),
  ]);

  return (
    <div className="p-3 space-y-3 font-['Noto_Sans_JP'] text-gray-900 dark:text-gray-100">
      {field('title', '題')}
      {stages.length > 0 && (
        <div className="space-y-1">
          <label className="block space-y-1">
            <span className="text-xs text-gray-500 dark:text-gray-400">段階</span>
            <select
              value={stage}
              onChange={e => sendChapterCommand({ action: 'move', id: ch.id, stage: e.target.value })}
              className={input}
            >
              {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              <option value={NO_STAGE}>段階未定</option>
            </select>
          </label>
          <div className="flex gap-1.5">
            <button type="button" className={small} disabled={!canUp} onClick={() => sendChapterCommand({ action: 'shift', id: ch.id, dir: -1 })}>
              <ArrowUp className="inline h-3 w-3 mr-0.5" aria-hidden="true" />前へ
            </button>
            <button type="button" className={small} disabled={!canDown} onClick={() => sendChapterCommand({ action: 'shift', id: ch.id, dir: 1 })}>
              <ArrowDown className="inline h-3 w-3 mr-0.5" aria-hidden="true" />後ろへ
            </button>
          </div>
        </div>
      )}
      {field('summary', stale ? '概要（本文より古くなっています）' : '概要', true, 'この章で何が起きるか')}
      {field('setting', '場所')}
      {field('mood', '雰囲気')}
      <div className="space-y-1">
        <span className="text-xs text-gray-500 dark:text-gray-400">登場人物</span>
        <div className="flex flex-wrap gap-1">
          {currentProject.characters.length === 0 && <span className="text-xs text-gray-400">人物がまだいません</span>}
          {currentProject.characters.map(c => {
            const on = cast.some(x => x.character?.id === c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleCast(c.id)}
                className={`px-2.5 py-0.5 rounded-full border text-xs ${on ? 'bg-ai-700 border-ai-700 text-white' : 'border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
              >
                {c.name || '名前なし'}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {minors.map(name => (
            <span key={name} className="inline-flex items-center gap-0.5 pl-2 pr-1 py-0.5 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 text-xs text-amber-800 dark:text-amber-200">
              {name}
              <button type="button" aria-label={`端役「${name}」を外す`} onClick={() => setCast((ch.characters ?? []).filter(e => e !== name))} className="px-1 hover:text-red-600">×</button>
            </span>
          ))}
          <input
            value={minorInput}
            onChange={e => setMinorInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addMinor(); } }}
            onBlur={addMinor}
            placeholder="端役を名前で足す"
            aria-label="端役を名前で足す"
            className="w-32 px-2 py-0.5 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs"
          />
        </div>
      </div>
      <label className="block space-y-1">
        <span className="text-xs text-gray-500 dark:text-gray-400">重要な出来事（1行に1つ）</span>
        <textarea value={events} onChange={e => setEvents(e.target.value)} onBlur={commitEvents} rows={3} className={`${input} resize-y`} />
      </label>
      <details className="space-y-2">
        <summary className="cursor-pointer text-xs text-gray-500 dark:text-gray-400">知識の変化・伏線のメモ</summary>
        {field('knowledge', '知識の変化（誰が何を知る／知らないまま）', true)}
        {field('foreshadowing', '伏線のメモ（置く・ほのめかす・回収する）', true)}
      </details>
      {fsPoints.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {fsPoints.map(p => <span key={p.id} className="px-2 py-0.5 rounded-md bg-pink-50 dark:bg-pink-900/30 text-pink-700 dark:text-pink-300 text-xs">{p.label}</span>)}
        </div>
      )}
      <div className="space-y-1.5">
        <span className="text-xs text-gray-500 dark:text-gray-400">AI</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={aiBtn} onClick={() => sendChapterCommand({ action: 'enhance', id: ch.id })}>AIで肉付け・分割の相談</button>
          {hasDraft && <button type="button" className={aiBtn} onClick={() => sendChapterCommand({ action: 'refreshSummary', id: ch.id })}>本文から概要を作り直す</button>}
          <button type="button" className={aiBtn} onClick={() => onAskAi(`第${index + 1}章「${ch.title}」は物語の中でどんな役割を果たしていますか。弱ければ強める案もください。`)}>この章についてAIに相談</button>
        </div>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-gray-500 dark:text-gray-400">章の操作</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={small} onClick={() => sendChapterCommand({ action: 'insertBefore', id: ch.id })}>前に章を挟む</button>
          {hasDraft && <button type="button" className={small} onClick={() => sendChapterCommand({ action: 'splitDraft', id: ch.id })}>本文を複数の章に分ける</button>}
          <button type="button" className={small} onClick={() => sendChapterCommand({ action: 'history', id: ch.id })}>履歴</button>
          <button type="button" className={`${small} text-red-600 dark:text-red-400`} onClick={() => sendChapterCommand({ action: 'delete', id: ch.id })}>削除</button>
        </div>
      </div>
      <button
        type="button"
        onClick={() => sendChapterCommand({ action: 'write', id: ch.id })}
        className="w-full px-3 py-2 rounded-lg bg-ai-700 hover:bg-ai-800 text-white text-sm font-bold"
      >
        この章を書く（執筆の駅へ）
      </button>
    </div>
  );
};
