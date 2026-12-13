import { describe, it, expect } from 'vitest';
import type { Chapter } from '../../types/project/chapter';
import type { Project } from '../../types/project/project';
import {
  STRUCTURE_STAGES,
  boardColumns,
  boardIssues,
  boardStages,
  extractStagesFromPlan,
  guessStages,
  moveChapterToStage,
  stageOf,
  NO_STAGE,
} from '../../components/station/chapterBoardModel';
import { resolveCast, castNames } from '../../components/station/chapterBoardModel';
import { gateChecks } from '../../components/station/stationModel';
import { chapterFromPlan } from '../../components/station/useChapterBoardAI';

const ch = (id: string, stage?: string): Chapter => ({ id, title: `章${id}`, summary: 's', stage });
const project = (chapters: Chapter[], structure: Project['plot']['structure'] = 'kishotenketsu'): Project =>
  ({
    id: 'p',
    title: 't',
    chapters,
    characters: [{ id: 'yui', name: 'ユイ' }, { id: 'roku', name: 'ロク' }],
    plot: { theme: '', setting: '', hook: '', protagonistGoal: '', mainObstacle: '', structure, ki: '導入のメモ' },
    synopsis: '',
  }) as unknown as Project;
const ks = STRUCTURE_STAGES.kishotenketsu;

describe('章立ての絵コンテ', () => {
  it('構成の枠組みから段階の列を作り、構成メモを添える', () => {
    const p = project([]);
    expect(boardStages(p).map(s => s.label)).toEqual(['起', '承', '転', '結']);
    expect(boardStages(p)[0].note).toBe('導入のメモ');
    expect(boardStages(project([], 'heroes-journey'))).toHaveLength(8);
    const none = project([]);
    none.plot = { ...none.plot, structure: undefined };
    expect(boardStages(none)).toEqual([]);
  });

  it('今の枠組みに無い段階の章は段階未定の列に入る（値は消さない）', () => {
    const p = project([ch('1', 'ki'), ch('2', 'act2'), ch('3')]);
    const cols = boardColumns(p);
    expect(cols.map(c => c.stage?.key ?? NO_STAGE)).toEqual(['ki', 'sho', 'ten', 'ketsu', NO_STAGE]);
    expect(cols[4].chapters.map(c => c.id)).toEqual(['2', '3']);
    expect(p.chapters[1].stage).toBe('act2');
  });

  it('別の段階へ移すと、移した先の段階の最後に入り、段階の順に並ぶ', () => {
    const list = [ch('1', 'ki'), ch('2', 'sho'), ch('3', 'sho'), ch('4', 'ten')];
    const next = moveChapterToStage(list, ks, '4', 'sho');
    expect(next.map(c => c.id)).toEqual(['1', '2', '3', '4']);
    expect(next[3].stage).toBe('sho');
    const back = moveChapterToStage(list, ks, '2', 'ten');
    expect(back.map(c => `${c.id}${c.stage}`)).toEqual(['1ki', '3sho', '4ten', '2ten']);
  });

  it('カードの上に落とすと、その章の前に入る', () => {
    const list = [ch('1', 'ki'), ch('2', 'sho'), ch('3', 'sho')];
    expect(moveChapterToStage(list, ks, '3', 'sho', '2').map(c => c.id)).toEqual(['1', '3', '2']);
    expect(moveChapterToStage(list, ks, '1', 'sho', '3').map(c => `${c.id}${c.stage}`)).toEqual(['2sho', '1sho', '3sho']);
  });

  it('章のまだ無い段階へ移すと、前の段階の後ろに入る', () => {
    const list = [ch('1', 'ki'), ch('2', 'ketsu'), ch('3', 'sho')];
    const next = moveChapterToStage(list, ks, '3', 'ten');
    expect(next.map(c => `${c.id}${c.stage}`)).toEqual(['1ki', '3ten', '2ketsu']);
  });

  it('段階未定の章は並び順から仮に割り振れる（決まっている章はそのまま）', () => {
    const list = [ch('1'), ch('2'), ch('3', 'ketsu'), ch('4'), ch('5'), ch('6'), ch('7'), ch('8')];
    const next = guessStages(list, ks);
    expect(next.map(c => stageOf(c, ks))).toEqual(['ki', 'ki', 'ketsu', 'sho', 'ten', 'ten', 'ketsu', 'ketsu']);
  });

  it('点検：章が無い段階と段階未定の章を数え、出口の点検に出る', () => {
    const p = project([ch('1', 'ki'), ch('2', 'sho'), ch('3')]);
    const issues = boardIssues(p);
    expect(issues.emptyStages.map(s => s.label)).toEqual(['転', '結']);
    expect(issues.undecided.map(c => c.id)).toEqual(['3']);
    const texts = gateChecks('chapter', p).map(c => c.text);
    expect(texts).toContain('章がない段階がある（「転」「結」）');
    expect(texts).toContain('1章の段階が未定');
  });

  it('AIの章立て案から段階の名前を拾う（合わないものは空）', () => {
    const content = [
      '第1章: 手紙', '概要: a', '伏線: なし', '段階: 起',
      '第2章: 坂', '概要: b', '段階: 承（展開）',
      '第3章: 星', '概要: c', '段階: よく分からない',
    ].join('\n');
    expect(extractStagesFromPlan(content, 3, ks)).toEqual(['ki', 'sho', NO_STAGE]);
  });

  it('案の章を作るとき、登場人物の名前を人物のIDに直し、知らない名前は端役として残す', () => {
    const p = project([]);
    const c = chapterFromPlan(p, { title: 'x', summary: 'y', stage: 'ten', characters: ['ユイ', 'ロク（灯台守）', '知らない人'] });
    expect(c.characters).toEqual(['yui', 'roku', '知らない人']);
    expect(c.stage).toBe('ten');
  });
});

describe('resolveCast / castNames', () => {
  const p = { characters: [{ id: 'c1', name: '佐藤 葵' }, { id: 'c2', name: '健' }] } as unknown as Parameters<typeof resolveCast>[0];
  it('IDでも名前でも作品の人物に結びつけ、当たらない名前は端役として残す', () => {
    const r = resolveCast(p, ['c1', '健', '葵', '八百屋の主人']);
    expect(r.map(x => x.character?.id)).toEqual(['c1', 'c2', 'c1', undefined]);
    expect(castNames(p, ['c1', '健', '葵', '八百屋の主人'])).toEqual([
      { name: '佐藤 葵', registered: true },
      { name: '健', registered: true },
      { name: '八百屋の主人', registered: false },
    ]);
  });
});
