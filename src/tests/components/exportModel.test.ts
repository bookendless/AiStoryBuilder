import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFS,
  closeRuby,
  episodesOf,
  findBrokenRuby,
  findKanaVariants,
  fixBrokenRubyIn,
  formatText,
  hasBrokenRuby,
  markSegments,
  normalizePrefs,
  parseTags,
  parseTakes,
  splitAtSceneBreak,
  stripMarks,
  unifyKana,
} from '../../components/station/exportModel';
import type { Project } from '../../types/project/project';

const off = { indent: false, blank: 'keep' as const, dots: false, bang: false };

const project = (chapters: { title: string; draft: string }[], glossary: { term: string; reading?: string }[] = []): Project =>
  ({
    id: 'p', title: 't', description: '', synopsis: '', draft: '', characters: [],
    plot: {}, chapters: chapters.map((c, i) => ({ id: `c${i + 1}`, title: c.title, summary: '', draft: c.draft })),
    glossary: glossary.map((g, i) => ({ id: `g${i}`, term: g.term, reading: g.reading, definition: '', category: 'other', createdAt: new Date() })),
  }) as unknown as Project;

describe('formatText', () => {
  it('段落の頭を一字下げ、「」で始まる行と下げ済みの行は下げない', () => {
    const r = formatText('地の文。\n「会話」\n　下げ済み', { ...off, indent: true }, 'keep');
    expect(stripMarks(r.text)).toBe('　地の文。\n「会話」\n　下げ済み');
    expect(r.counts.indent).toBe(1);
  });

  it('…と―を2つ組にそろえ、すでに2つ組の所は変えない', () => {
    const r = formatText('あ…い……う―え', { ...off, dots: true }, 'keep');
    expect(stripMarks(r.text)).toBe('あ……い……う――え');
    expect(r.counts.dots).toBe(2);
  });

  it('！？のあとを一字空ける。」の前と行末は空けない', () => {
    const r = formatText('え！？どうして\n「待って！」\n来た！', { ...off, bang: true }, 'keep');
    expect(stripMarks(r.text)).toBe('え！？　どうして\n「待って！」\n来た！');
    expect(r.counts.bang).toBe(1);
  });

  it('なろう向けに傍点を1字ずつ「・」のルビへ変え、ルビはそのまま', () => {
    const r = formatText('《《開けるな》》と｜灯台守《とうだいもり》', off, 'narou');
    expect(stripMarks(r.text)).toBe('｜開《・》｜け《・》｜る《・》｜な《・》と｜灯台守《とうだいもり》');
    expect(r.counts.ruby).toBe(1);
  });

  it('原稿ファイル向けに、ルビを親文字だけ・かっこ書きにできる', () => {
    expect(stripMarks(formatText('局長《きょくちょう》と《《強調》》', off, 'plain').text)).toBe('局長と強調');
    expect(stripMarks(formatText('局長《きょくちょう》', off, 'paren').text)).toBe('局長（きょくちょう）');
  });

  it('空行：段落ごとに足す／続く空行を1つに詰める', () => {
    const each = formatText('一\n二\n\n三', { ...off, blank: 'each' }, 'keep');
    expect(stripMarks(each.text)).toBe('一\n\n二\n\n三');
    expect(each.counts.blank).toBe(1);
    const tight = formatText('一\n\n\n\n二', { ...off, blank: 'tight' }, 'keep');
    expect(tight.text).toBe('一\n\n二');
    expect(tight.counts.blank).toBe(2);
  });

  it('場面の区切りの行は整えない。縦中横は数えるだけ', () => {
    const r = formatText('◇\n12時に3人', { ...off, indent: true }, 'keep', { tcy: true });
    expect(stripMarks(r.text)).toBe('◇\n　12時に3人');
    expect(r.counts.tcy).toBe(2);
  });

  it('印は markSegments で取り出せ、空の印は足した空行', () => {
    const segs = markSegments(formatText('一\n二', { ...off, blank: 'each', indent: true }, 'keep').text);
    expect(segs.filter(s => s.mark).map(s => s.text)).toEqual(['　', '', '　']);
  });
});

describe('話と分け方', () => {
  it('真ん中に近い場面の区切りで2つに分ける。区切りがなければ分けない', () => {
    expect(splitAtSceneBreak('前半\n\n◇\n\n後半')).toEqual(['前半', '後半']);
    expect(splitAtSceneBreak('区切りなし')).toBeNull();
  });

  it('目安を超える話だけ前編・後編にし、本文のない章は飛ばす', () => {
    const p = project([{ title: '一', draft: 'あ'.repeat(10) }, { title: '二', draft: '' }, { title: '三', draft: `${'い'.repeat(20)}\n◇\n${'う'.repeat(20)}` }]);
    const eps = episodesOf(p, 15, true);
    expect(eps.map(e => e.key)).toEqual(['c1', 'c3#1', 'c3#2']);
    expect(eps[1].title).toBe('三（前編）');
    expect(episodesOf(p, 15, false).map(e => e.key)).toEqual(['c1', 'c3']);
  });
});

describe('渡す前の点検', () => {
  it('閉じ忘れたルビを見つけ、読みのかなのあとで閉じる', () => {
    expect(hasBrokenRuby('｜灯台守《とうだいもり》の地図')).toBe(false);
    expect(hasBrokenRuby('｜灯台守《とうだいもり の地図')).toBe(true);
    expect(closeRuby('｜灯台守《とうだいもり の地図')).toBe('｜灯台守《とうだいもり》 の地図');
    expect(closeRuby('閉じ》だけ')).toBeNull();
    const p = project([{ title: '一', draft: '正しい《ただしい》\n｜星図《せいず を広げた' }]);
    expect(findBrokenRuby(p)).toMatchObject([{ chapterId: 'c1', line: 1, fixable: true }]);
    expect(fixBrokenRubyIn(p.chapters[0].draft!)).toBe('正しい《ただしい》\n｜星図《せいず》 を広げた');
  });

  it('用語集の語が読みのかなで書かれた所を見つけ、ルビの中は変えずにそろえる', () => {
    const p = project([{ title: '一', draft: 'とうだいもりが来た。灯台守《とうだいもり》だ。' }], [{ term: '灯台守', reading: 'トウダイモリ' }]);
    expect(findKanaVariants(p)).toMatchObject([{ term: '灯台守', reading: 'とうだいもり', count: 1 }]);
    expect(unifyKana(p.chapters[0].draft!, 'とうだいもり', '灯台守')).toBe('灯台守が来た。灯台守《とうだいもり》だ。');
  });
});

describe('好みと付属品', () => {
  it('保存された好みの欠けを決まった値で埋める', () => {
    const p = normalizePrefs({ dest: 'epub', epub: { vertical: false }, book: { preset: 'draft' } });
    expect(p.dest).toBe('epub');
    expect(p.epub.vertical).toBe(false);
    expect(p.epub.tcy).toBe(DEFAULT_PREFS.epub.tcy);
    expect(p.book.sec.characters).toBe(false);
    expect(normalizePrefs(null).dest).toBe('web');
  });

  it('AIの案とタグを読み取る（今のタグと同じものは除く）', () => {
    expect(parseTakes('{"items":[{"note":"短め","text":"紹介文"}]}')).toEqual([{ note: '短め', text: '紹介文' }]);
    expect(parseTakes('だめ')).toBeNull();
    expect(parseTags('```json\n{"tags":["#手紙","星","手紙","ほのぼの"]}\n```', ['ほのぼの'])).toEqual(['手紙', '星']);
  });
});
