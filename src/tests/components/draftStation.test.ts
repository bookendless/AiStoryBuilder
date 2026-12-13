import { describe, it, expect, beforeEach } from 'vitest';
import { createSampleProject } from '../../data/sampleProject';
import {
  buildRewritePrompt,
  chapterStates,
  getBulkProgress,
  setBulkProgress,
  resetBulkProgress,
} from '../../components/station/draftCommands';
import {
  getStationSelection,
  setStationSelection,
  clearStationSelection,
  sameSelection,
} from '../../components/station/selection';
import { describeSelection, describeSituation, quickAsksFor } from '../../components/station/companionModel';
import { STATIONS } from '../../components/station/stationModel';

const draftStation = STATIONS.find(s => s.key === 'draft')!;

describe('選択中', () => {
  beforeEach(() => clearStationSelection());

  it('同じものを選び直しても変わらず、外すと null になる', () => {
    setStationSelection({ kind: 'character', id: 'a' });
    const first = getStationSelection();
    setStationSelection({ kind: 'character', id: 'a' });
    expect(getStationSelection()).toBe(first);
    clearStationSelection();
    expect(getStationSelection()).toBeNull();
  });

  it('本文の選択は位置と文字列が同じときだけ同じとみなす', () => {
    const a = { kind: 'text' as const, chapterId: 'c', text: 'あ', start: 0, end: 1 };
    expect(sameSelection(a, { ...a })).toBe(true);
    expect(sameSelection(a, { ...a, start: 1, end: 2 })).toBe(false);
    expect(sameSelection(a, { kind: 'character', id: 'c' })).toBe(false);
  });

  it('帯の表示は人物名と本文の頭を出す', () => {
    const p = createSampleProject();
    const c = p.characters[0];
    expect(describeSelection({ kind: 'character', id: c.id }, p)).toBe(`人物：${c.name}`);
    const long = 'あ'.repeat(30);
    expect(describeSelection({ kind: 'text', chapterId: 'x', text: long, start: 0, end: 30 }, p)).toBe(`文：「${'あ'.repeat(24)}…」`);
  });
});

describe('AI相談に渡すもの', () => {
  it('駅・章・選んでいる人物を前提として書き、人物の頼みごとを先頭に足す', () => {
    const p = createSampleProject();
    const c = p.characters[0];
    const sel = { kind: 'character' as const, id: c.id };
    const text = describeSituation(draftStation, sel, p, '第一章');
    expect(text).toContain('いまの駅：執筆');
    expect(text).toContain('開いている章：第一章');
    expect(text).toContain(`選んでいる人物：${c.name}`);
    expect(quickAsksFor(draftStation, sel, p)[0].label).toBe(`${c.name}について`);
    expect(quickAsksFor(draftStation, null, p).length).toBeGreaterThan(0);
  });
});

describe('執筆の駅', () => {
  it('章の状態は、草案なし・草案あり・物語状態を確定済みに分かれる', () => {
    const p = createSampleProject();
    const [a, b, c] = p.chapters;
    a.draft = '';
    b.draft = '本文';
    c.draft = '本文';
    p.narrativeMemory = { ...(p.narrativeMemory ?? {}), enabled: true, records: [{ chapterId: c.id }] } as unknown as typeof p.narrativeMemory;
    const s = chapterStates(p);
    expect(s[a.id]).toBe('empty');
    expect(s[b.id]).toBe('draft');
    expect(s[c.id]).toBe('confirmed');
  });

  it('物語状態を使っていなければ、記録があっても確定済みにしない', () => {
    const p = createSampleProject();
    const c = p.chapters[0];
    c.draft = '本文';
    p.narrativeMemory = { enabled: false, records: [{ chapterId: c.id }] } as unknown as typeof p.narrativeMemory;
    expect(chapterStates(p)[c.id]).toBe('draft');
  });

  it('書き直しの指示は、前後の文脈と書き直す部分を分け、部分だけを返させる', () => {
    const prompt = buildRewritePrompt({ projectTitle: '星', chapterTitle: '手紙', before: '前の文。', target: '直す文。', after: '後の文。', direction: 'shorter' });
    expect(prompt.indexOf('前の文。')).toBeLessThan(prompt.indexOf('直す文。'));
    expect(prompt.indexOf('直す文。')).toBeLessThan(prompt.indexOf('後の文。'));
    expect(prompt).toContain('7割');
    expect(prompt).toContain('書き直した部分の本文だけ');
  });

  it('一括下書きの進み具合は関数でも更新でき、リセットで空に戻る', () => {
    setBulkProgress({ ids: ['a', 'b'], done: [], current: 'a', running: true, stopping: false });
    setBulkProgress(prev => ({ ...prev, done: [...prev.done, 'a'], current: 'b' }));
    expect(getBulkProgress()).toMatchObject({ done: ['a'], current: 'b', running: true });
    resetBulkProgress();
    expect(getBulkProgress()).toMatchObject({ ids: [], running: false });
  });
});
