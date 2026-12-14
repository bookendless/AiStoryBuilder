import { describe, it, expect } from 'vitest';
import type { Project } from '../../types/project/project';
import type { CharacterRelationship } from '../../types/project/character';
import {
  applyLink,
  chapterCount,
  circleOrder,
  countCrossings,
  groupOf,
  guessGroup,
  openSlots,
  parseCandidates,
  parseFields,
  parseRelProposals,
  parseVoice,
  relPairs,
  removePair,
  viewFrom,
  voiceLine,
} from '../../components/station/castModel';

const rel = (id: string, from: string, to: string, type: CharacterRelationship['type'], extra: Partial<CharacterRelationship> = {}): CharacterRelationship =>
  ({ id, from, to, type, strength: 3, ...extra });

const project = (extra: Partial<Project> = {}): Project =>
  ({
    id: 'p',
    title: '星降る街',
    chapters: [],
    characters: [
      { id: 'yui', name: 'ユイ', role: '主人公・見習い配達人', appearance: '', personality: '頑固', background: '', speechStyle: '一人称は「わたし」。「届けるまでが、配達だから」' },
      { id: 'roku', name: 'ロク', role: '灯台守。ユイの師', appearance: '', personality: '', background: '' },
      { id: 'boss', name: '郵便局長', role: '敵役', appearance: '', personality: '', background: '', castGroup: 'side' },
    ],
    plot: { theme: '記憶', setting: '港町', hook: '', protagonistGoal: '父に手紙を届ける', mainObstacle: '呪い', ending: '' },
    synopsis: '',
    relationships: [],
    ...extra,
  }) as unknown as Project;

describe('キャスト表', () => {
  it('列は castGroup を優先し、なければ役割の文字から推定する', () => {
    const p = project();
    expect(groupOf(p.characters[0])).toBe('lead');
    expect(groupOf(p.characters[1])).toBe('ally');
    expect(groupOf(p.characters[2])).toBe('side');
    expect(guessGroup('ライバルの配達人')).toBe('opp');
    expect(guessGroup('パン屋の娘')).toBe('side');
    expect(guessGroup('16歳、男性、主人公の相棒')).toBe('ally');
    expect(guessGroup('主人公を追う刑事、宿敵')).toBe('opp');
    expect(guessGroup('17歳、女性、主人公')).toBe('lead');
  });

  it('口調の見本は「」の台詞を優先する', () => {
    expect(voiceLine(project().characters[0])).toBe('「届けるまでが、配達だから」');
    expect(voiceLine({ speechStyle: 'ぶっきらぼうな男言葉' } as never)).toBe('ぶっきらぼうな男言葉');
  });

  it('空いている役まわり：役割の文字か主人公との関係で埋まる', () => {
    expect(openSlots(project()).map(s => s.key)).toEqual(['rival', 'buddy']);
    const p = project({ relationships: [rel('r', 'boss', 'yui', 'rival')] });
    expect(openSlots(p).map(s => s.key)).toEqual(['buddy']);
    expect(openSlots(project({ characters: [] }))).toEqual([]);
  });

  it('章の登場人物は ID でも名前でも数える', () => {
    const p = project({ chapters: [{ id: 'c1', characters: ['yui'] }, { id: 'c2', characters: ['ユイ', 'ロク'] }, { id: 'c3', characters: [] }] as never });
    expect(chapterCount(p, 'yui')).toBe(2);
    expect(chapterCount(p, 'roku')).toBe(1);
  });
});

describe('関係（すれ違い）', () => {
  it('A→B と B→A の記録を2人ごとにまとめ、種類が違えばすれ違い', () => {
    const p = project({ relationships: [rel('1', 'yui', 'boss', 'enemy', { fromCallsTo: '局長' }), rel('2', 'boss', 'yui', 'mentor', { fromCallsTo: '見習い' }), rel('3', 'yui', 'roku', 'mentor', { fromCallsTo: 'ロクさん', toCallsFrom: '嬢ちゃん' })] });
    const pairs = relPairs(p);
    expect(pairs).toHaveLength(2);
    const ys = pairs.find(x => x.b === 'boss')!;
    expect([ys.typeA, ys.typeB, ys.callA, ys.callB]).toEqual(['enemy', 'mentor', '局長', '見習い']);
    expect(viewFrom(ys, 'boss')).toMatchObject({ other: 'yui', type: 'mentor', theirs: 'enemy', call: '見習い' });
    const yr = pairs.find(x => x.b === 'roku')!;
    expect([yr.typeA, yr.typeB, yr.callB]).toEqual(['mentor', 'mentor', '嬢ちゃん']);
  });

  it('いない人物への記録と自分への記録は数えない', () => {
    const p = project({ relationships: [rel('1', 'yui', 'ghost', 'friend'), rel('2', 'yui', 'yui', 'friend')] });
    expect(relPairs(p)).toEqual([]);
  });

  it('すれ違いで結ぶと2本にそろえ、今の記録の強さとメモは残す', () => {
    const list = [rel('1', 'yui', 'boss', 'enemy', { strength: 5, notes: 'メモ' })];
    const out = applyLink(list, { from: 'boss', to: 'yui', type: 'mentor', reverse: 'enemy', fromCallsTo: '見習い', toCallsFrom: '局長' });
    expect(out).toHaveLength(2);
    const old = out.find(r => r.id === '1')!;
    expect(old).toMatchObject({ from: 'yui', to: 'boss', type: 'enemy', strength: 5, notes: 'メモ', fromCallsTo: '局長', toCallsFrom: '見習い' });
    const added = out.find(r => r.id !== '1')!;
    expect(added).toMatchObject({ from: 'boss', to: 'yui', type: 'mentor', strength: 5, fromCallsTo: '見習い', toCallsFrom: '局長' });
  });

  it('お互い同じにすると、記録は消さずに同じ種類にそろえる', () => {
    const list = [rel('1', 'yui', 'boss', 'enemy'), rel('2', 'boss', 'yui', 'mentor')];
    const out = applyLink(list, { from: 'yui', to: 'boss', type: 'rival', reverse: null, fromCallsTo: '', toCallsFrom: '' });
    expect(out.map(r => r.type)).toEqual(['rival', 'rival']);
    const fresh = applyLink([], { from: 'yui', to: 'roku', type: 'friend', reverse: 'friend', fromCallsTo: 'ロクさん', toCallsFrom: '' });
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ from: 'yui', to: 'roku', type: 'friend', strength: 3, fromCallsTo: 'ロクさん' });
  });

  it('2人の間の記録をまとめて消す', () => {
    const list = [rel('1', 'yui', 'boss', 'enemy'), rel('2', 'boss', 'yui', 'mentor'), rel('3', 'yui', 'roku', 'mentor')];
    expect(removePair(list, 'boss', 'yui').map(r => r.id)).toEqual(['3']);
  });
});

describe('キャスト表のAIの返事', () => {
  const chars = project().characters;
  it('人物の候補・欄の案を読む', () => {
    expect(parseCandidates('案です\n[{"name":"ミナ","role":"相棒","speech":"「今日の星はこげ茶色！」"}, {"role":"名前なし"}]')).toEqual([
      { name: 'ミナ', role: '相棒', appearance: '', personality: '', background: '', speechStyle: '「今日の星はこげ茶色！」', reason: '' },
    ]);
    expect(parseFields('{"appearance":"白い髭","personality":" ","extra":"x"}', ['appearance', 'personality'])).toEqual({ appearance: '白い髭' });
    expect(parseFields('なし', ['appearance'])).toBeNull();
  });

  it('声の聞き比べは名前で人物に結びつける（知らない名前は捨てる）', () => {
    const v = parseVoice('{"answers":[{"name":"ユイ","line":"「パン！」","note":""},{"name":"だれか","line":"x"},{"name":"局長","line":"「規則です」","note":"ロクと似ている"}]}', chars);
    expect(v).toEqual([{ id: 'yui', line: '「パン！」', note: '' }, { id: 'boss', line: '「規則です」', note: 'ロクと似ている' }]);
  });

  it('関係の案：知らない種類は「その他」、同じ逆向きはすれ違いにしない', () => {
    const r = parseRelProposals('[{"from":"ユイ","to":"ロク","type":"mentor","reverseType":"mentor"},{"from":"ユイ","to":"郵便局長","type":"boss","reverseType":"friend","fromCallsTo":"局長"},{"from":"ユイ","to":"ユイ","type":"friend"}]', chars);
    expect(r).toHaveLength(2);
    expect(r![0]).toMatchObject({ from: 'yui', to: 'roku', type: 'mentor', reverse: null });
    expect(r![1]).toMatchObject({ from: 'yui', to: 'boss', type: 'other', reverse: 'friend', fromCallsTo: '局長' });
  });
});

describe('相関図の並び順', () => {
  it('交差を数える', () => {
    expect(countCrossings(['a', 'b', 'c', 'd'], [['a', 'c'], ['b', 'd']])).toBe(1);
    expect(countCrossings(['a', 'b', 'c', 'd'], [['a', 'b'], ['c', 'd']])).toBe(0);
  });

  it('つながる人を隣に置き、交差をなくす。先頭は指定した人', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const links: [string, string][] = [['a', 'd'], ['d', 'b'], ['b', 'e'], ['e', 'c'], ['c', 'f'], ['f', 'a']];
    expect(countCrossings(ids, links)).toBeGreaterThan(0);
    const o = circleOrder(ids, links, 'a');
    expect(o[0]).toBe('a');
    expect([...o].sort()).toEqual([...ids].sort());
    expect(countCrossings(o, links)).toBe(0);
  });
});
