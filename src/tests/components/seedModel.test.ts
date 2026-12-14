import { describe, it, expect } from 'vitest';
import type { Project } from '../../types/project/project';
import {
  SEED_FIELDS,
  buildAltsPrompt,
  buildDiagPrompt,
  buildOnePrompt,
  buildPolishPrompt,
  buildSeedsPrompt,
  clip,
  filledCount,
  loglineParts,
  loglineText,
  parseAlts,
  parseDiag,
  parseOne,
  parseSeeds,
  weakest,
} from '../../components/station/seedModel';

const plot = {
  theme: '失くしたものは、届け直せる',
  setting: '毎晩、星が一つずつ消えていく港町。',
  hook: '',
  protagonistGoal: '行方不明の父に、母の手紙を届ける',
  mainObstacle: '記憶を失う呪い',
  ending: '',
};

const project = (extra: Partial<Project> = {}): Project =>
  ({
    id: 'p',
    title: '星降る街の配達人',
    description: '',
    mainGenre: 'ファンタジー',
    targetReader: '中高生',
    chapters: [],
    characters: [{ id: 'c1', name: 'ユイ', role: '主人公', appearance: '', personality: '', background: '' }],
    plot,
    ...extra,
  }) as unknown as Project;

describe('seedModel', () => {
  it('旧画面と同じ6欄・同じ上限字数', () => {
    expect(SEED_FIELDS.map(f => [f.key, f.max])).toEqual([
      ['theme', 100], ['setting', 300], ['hook', 300], ['protagonistGoal', 100], ['mainObstacle', 100], ['ending', 200],
    ]);
  });

  it('一文企画書を欄から組み立て、空き欄は［名前］で見せる', () => {
    expect(filledCount(plot)).toBe(4);
    const parts = loglineParts(plot);
    const slots = parts.filter(p => p.kind === 'slot');
    expect(slots).toHaveLength(6);
    expect(slots.filter(p => p.kind === 'slot' && p.empty).map(p => p.kind === 'slot' && p.key)).toEqual(['hook', 'ending']);
    const text = loglineText(plot);
    expect(text).toContain('毎晩、星が一つずつ消えていく港町で、主人公は行方不明の父に、母の手紙を届けるために動く。');
    expect(text).toContain('［物語の引き］');
    expect(text).toContain('失くしたものは、届け直せる物語。');
  });

  it('clip は句点を落として長ければ切る', () => {
    expect(clip('港町。', 10)).toBe('港町');
    expect(clip('あいうえおかきくけこさ', 5)).toBe('あいうえお…');
    expect(loglineText(undefined)).toContain('［舞台］');
  });

  it('プロンプトに今の種と上限字数が入る', () => {
    const p = project();
    expect(buildAltsPrompt(p, 'hook')).toContain('300文字以内');
    expect(buildAltsPrompt(p, 'theme')).toContain('今の「テーマ」とは違う方向');
    expect(buildOnePrompt(p, 'theme', 'shorten')).toContain('100文字以内に縮めて');
    expect(buildOnePrompt(p, 'ending', 'strengthen', '結末が空き')).toContain('結末が空き');
    expect(buildDiagPrompt(p)).toContain('"axis": "payoff"');
    expect(buildSeedsPrompt(p)).toContain('"protagonistGoal"');
    expect(buildPolishPrompt(p)).toContain('［物語の引き］');
    expect(buildPolishPrompt(p)).toContain('主人公の目標: 行方不明の父に');
  });

  it('parseAlts は items でも配列でも読む', () => {
    expect(parseAlts('{"items":[{"dir":"静かに","text":"A"},{"dir":"強く","text":"B"},{"dir":"意外に","text":"C"},{"dir":"x","text":"D"}]}')?.map(a => a.text)).toEqual(['A', 'B', 'C']);
    expect(parseAlts('```json\n[{"direction":"謎","content":"X"}]\n```')).toEqual([{ dir: '謎', text: 'X' }]);
    expect(parseAlts('すみません')).toBeNull();
  });

  it('parseOne は JSON か、ただの文を受け取る', () => {
    expect(parseOne('{"text":"短い案"}')).toBe('短い案');
    expect(parseOne('「港町の話」')).toBe('港町の話');
    expect(parseOne('{"foo":1}')).toBeNull();
    expect(parseOne('')).toBeNull();
  });

  it('parseDiag は見方の名前でも読み、点を1〜5に収め、知らない欄は既定に戻す', () => {
    const rows = parseDiag(JSON.stringify({ axes: [
      { axis: 'concrete', score: 4, comment: '絵が浮かぶ', field: 'setting' },
      { axis: '葛藤', score: 9, comment: 'ぶつかる', field: 'mainObstacle' },
      { axis: 'surprise', score: 0, comment: '引きが空き', field: 'nope' },
      { axis: 'coherence', score: '3', comment: '', field: 'ending' },
      { axis: 'payoff', score: 2, comment: '結末が空き', field: 'ending' },
    ] }));
    expect(rows?.map(r => [r.label, r.score, r.field])).toEqual([
      ['具体性', 4, 'setting'], ['葛藤', 5, 'mainObstacle'], ['意外性', 1, 'hook'], ['一貫性', 3, 'ending'], ['結末の手応え', 2, 'ending'],
    ]);
    expect(weakest(rows!)?.label).toBe('意外性');
    expect(parseDiag('{"axes":[{"axis":"concrete","score":3}]}')).toBeNull();
  });

  it('parseSeeds は4欄以上そろった案だけ、3つまで', () => {
    const full = (name: string) => ({ name, theme: 't', setting: 's', hook: 'h', protagonistGoal: 'g', mainObstacle: 'o', ending: 'e' });
    const got = parseSeeds(JSON.stringify([full('A'), { name: '欠け', theme: 't' }, full('B'), full('C'), full('D')]));
    expect(got?.map(s => s.name)).toEqual(['A', 'B', 'C']);
    expect(parseSeeds(JSON.stringify({ seeds: [{ ...full(''), name: '' }] }))?.[0].name).toBe('案1');
    expect(parseSeeds('[]')).toBeNull();
  });
});

describe('一文企画書のつなぎ', () => {
  it('欄の終わり方でつなぎを変える', () => {
    const t = loglineText({ theme: '記憶をどう手渡すか', setting: '図書館', hook: '古書', protagonistGoal: '本を返すこと', mainObstacle: '三日しかない', ending: '受け継がれる' });
    expect(t).toContain('本を返すことのために動く');
    expect(t).toContain('三日しかないという壁が立ちはだかる');
    expect(t).toContain('記憶をどう手渡すかを問う物語。');
  });
});
