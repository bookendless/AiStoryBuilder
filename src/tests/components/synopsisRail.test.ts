import { describe, it, expect } from 'vitest';
import type { Project } from '../../types/project/project';
import { stagesOf } from '../../components/station/plotBoardModel';
import {
  buildParaPrompt,
  buildWholePrompt,
  memoDrift,
  parseAssign,
  parseForeshadow,
  positionalStage,
  railFromAssign,
  railOf,
  railPatch,
  splitBySentences,
  splitParagraphs,
  splitSentences,
} from '../../components/station/synopsisRailModel';
import { applySynopsisPlan } from '../../components/station/useSynopsisRailAI';

const project = (synopsis: string, extra: Partial<Project> = {}, plot: Partial<Project['plot']> = {}): Project =>
  ({
    id: 'p',
    title: '星降る街',
    chapters: [],
    characters: [{ id: 'yui', name: 'ユイ', role: '主人公' }, { id: 'roku', name: 'ロク', role: '灯台守' }],
    plot: { theme: '記憶', setting: '港町', hook: '', protagonistGoal: '父に手紙を届ける', mainObstacle: '記憶を失う呪い', ending: '街に星を返す', structure: 'kishotenketsu', ...plot },
    synopsis,
    ...extra,
  }) as unknown as Project;

const KST = stagesOf('kishotenketsu');

describe('あらすじの段落レール', () => {
  it('空行で段落に分け、空行がなければ改行で、なければ1つの塊のまま', () => {
    expect(splitParagraphs('一。\r\n\r\n二。\n　\n三。')).toEqual(['一。', '二。', '三。']);
    expect(splitParagraphs('一。\n二。')).toEqual(['一。', '二。']);
    expect(splitParagraphs('一つの塊。続き。')).toEqual(['一つの塊。続き。']);
    expect(splitParagraphs('  \n ')).toEqual([]);
  });

  it('割り振りのない平文は、文章を変えずに位置から仮に割り振る', () => {
    const r = railOf(project('A。\n\nB。\n\nC。\n\nD。\n\nE。'));
    expect(r.map(x => x.text)).toEqual(['A。', 'B。', 'C。', 'D。', 'E。']);
    expect(r.map(x => x.stage)).toEqual(['ki', 'sho', 'ten', 'ten', 'ketsu']);
    expect(r.every(x => x.tentative)).toBe(true);
    expect(positionalStage(0, 1, KST)).toBe('ten');
  });

  it('保存した割り振りは、文章が同じならそのまま使う（空の段落も残る）', () => {
    const base = project('');
    const patch = railPatch(base, [
      { text: '結の段落。', stage: 'ketsu', tentative: false },
      { text: '起の段落。', stage: 'ki', tentative: false },
      { text: '', stage: 'sho', tentative: false },
    ]);
    expect(patch.synopsis).toBe('起の段落。\n\n結の段落。');
    const r = railOf(project(patch.synopsis, { synopsisStages: patch.synopsisStages }));
    expect(r.map(x => [x.text, x.stage, x.tentative])).toEqual([
      ['起の段落。', 'ki', false],
      ['', 'sho', false],
      ['結の段落。', 'ketsu', false],
    ]);
  });

  it('外で文章が変わったら、一致する段落の割り振りだけ残し、ほかは仮に戻す', () => {
    const saved = railPatch(project(''), [
      { text: '一。', stage: 'ki', tentative: false },
      { text: '二。', stage: 'ten', tentative: false },
    ]);
    const r = railOf(project('一。\n\n二。\n\n足した三。', { synopsisStages: saved.synopsisStages }));
    expect(r.map(x => [x.text, x.stage, x.tentative])).toEqual([
      ['一。', 'ki', false],
      ['二。', 'ten', false],
      ['足した三。', 'ketsu', true],
    ]);
    // 枠組みが変わったら全部仮
    const r2 = railOf(project('一。\n\n二。', { synopsisStages: saved.synopsisStages }, { structure: 'three-act' }));
    expect(r2.every(x => x.tentative)).toBe(true);
    expect(r2.map(x => x.stage)).toEqual(['act1', 'act3']);
  });

  it('1つの塊は、文の切れ目で段階の数まで分けられる（文字は変えない）', () => {
    const text = '港町でユイは手紙を託される。記憶が消えていく。鐘楼で父の声を聞く。「本当に？」と局長は言った。時計塔で星が落ちる。ユイは星を返す。';
    expect(splitSentences(text)).toHaveLength(6);
    const r = splitBySentences(railOf(project(text)), KST);
    expect(r).not.toBeNull();
    expect(r!.map(x => x.stage)).toEqual(['ki', 'sho', 'ten', 'ketsu']);
    expect(r!.map(x => x.text).join('')).toBe(text);
    expect(splitBySentences(railOf(project('一文だけ。')), KST)).toBeNull();
  });

  it('AIの振り分けを読み、隣り合う同じ段階の文はまとめる', () => {
    const keys = parseAssign('```json\n{"stages": ["起", "起", "承", "", "結"]}\n```', 5, KST);
    expect(keys).toEqual(['ki', 'ki', 'sho', null, 'ketsu']);
    const r = railFromAssign(['a。', 'b。', 'c。', 'd。', 'e。'], keys!, true);
    expect(r.map(x => [x.text, x.stage])).toEqual([['a。b。', 'ki'], ['c。', 'sho'], ['d。', null], ['e。', 'ketsu']]);
    expect(railFromAssign(['a', 'b'], ['ki', 'ki'], false)).toHaveLength(2);
    expect(parseAssign('だめ', 2, KST)).toBeNull();
  });

  it('伏線の候補は、あらすじにそのまま出てくる語句だけ残す', () => {
    const syn = 'ユイは青い切手の手紙を託される。';
    const list = parseForeshadow('{"items":[{"phrase":"「青い切手」","why":"記憶で払う切手"},{"phrase":"ない語句","why":"x"},{"phrase":"青い切手","why":"重複"}]}', syn);
    expect(list).toEqual([{ phrase: '青い切手', why: '記憶で払う切手' }]);
    expect(parseForeshadow('no', syn)).toBeNull();
  });

  it('構成メモにある人物名・かぎかっこの語が段落にないと、ずれとして出す', () => {
    const p = project('ユイが手紙を託される。', {}, { ki: '灯台守ロクがユイに「青い切手」の手紙を託す。' });
    const r = railOf(p).map(x => ({ ...x, stage: 'ki' }));
    expect(memoDrift(p, r, 'ki')).toEqual(['ロク', '青い切手']);
    expect(memoDrift(p, r, 'sho')).toEqual([]);
  });

  it('あらすじ案は、案のある段階の段落だけを入れ替える', () => {
    const base = railPatch(project(''), [
      { text: '起1。', stage: 'ki', tentative: false },
      { text: '起2。', stage: 'ki', tentative: false },
      { text: '承。', stage: 'sho', tentative: true },
    ]);
    const p = project(base.synopsis, { synopsisStages: base.synopsisStages });
    const out = applySynopsisPlan(p, { ki: '新しい起。', ten: '新しい転。' }, ['ki']);
    expect(out.synopsis).toBe('新しい起。\n\n承。');
    const all = applySynopsisPlan(p, { ki: '新しい起。', ten: '新しい転。' });
    expect(all.synopsis).toBe('新しい起。\n\n承。\n\n新しい転。');
  });

  it('プロンプトは構成メモ・前後の段落・JSONの形を含む', () => {
    const base = railPatch(project(''), [
      { text: '起の段落。', stage: 'ki', tentative: false },
      { text: '承の段落。', stage: 'sho', tentative: false },
      { text: '転の段落。', stage: 'ten', tentative: false },
    ]);
    const p = project(base.synopsis, { synopsisStages: base.synopsisStages }, { ki: '起のメモ' });
    const r = railOf(p);
    const fit = buildParaPrompt(p, r, { index: 1 }, 'fit', 1200);
    expect(fit).toContain('【前の段落】\n起の段落。');
    expect(fit).toContain('【次の段落】\n転の段落。');
    expect(fit).toContain('起のメモ');
    expect(fit).toContain('{"text"');
    const write = buildParaPrompt(p, r, { stage: 'ketsu' }, 'write', 1200);
    expect(write).toContain('【前の段落】\n転の段落。');
    expect(write).not.toContain('【次の段落】');
    const whole = buildWholePrompt(p, r, 'summary', 500);
    expect(whole).toContain('"結": "結の段落"');
    expect(whole).toContain('500字前後');
  });
});
