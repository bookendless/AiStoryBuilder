import { describe, it, expect } from 'vitest';
import type { Project } from '../../types/project/project';
import {
  TYPICAL_TENSION,
  buildMigrationPrompt,
  buildPlanPrompt,
  buildStagePrompt,
  hasContent,
  hasCustomTension,
  mapStages,
  parseCheck,
  parseStageText,
  peakIndex,
  readStageFields,
  stagesOf,
  tensionOf,
  tensionShifts,
} from '../../components/station/plotBoardModel';
import { applyPlotPlan } from '../../components/station/usePlotBoardAI';

const project = (plot: Partial<Project['plot']> = {}): Project =>
  ({
    id: 'p',
    title: '星降る街',
    chapters: [],
    characters: [{ id: 'yui', name: 'ユイ', role: '主人公' }],
    plot: { theme: '記憶', setting: '港町', hook: '', protagonistGoal: '父に手紙を届ける', mainObstacle: '記憶を失う呪い', ending: '街に星を返す', structure: 'kishotenketsu', ...plot },
    synopsis: '',
  }) as unknown as Project;

describe('構成のビート盤', () => {
  it('曲線は保存がなければ型どおり、段階の数が合わない保存は使わない', () => {
    expect(tensionOf(project(), 'kishotenketsu')).toEqual(TYPICAL_TENSION.kishotenketsu);
    expect(hasCustomTension(project(), 'kishotenketsu')).toBe(false);
    const p = project({ tension: { kishotenketsu: [10, 20, 130, -5], 'three-act': [1, 2] } });
    expect(tensionOf(p, 'kishotenketsu')).toEqual([10, 20, 100, 0]);
    expect(hasCustomTension(p, 'kishotenketsu')).toBe(true);
    expect(tensionOf(p, 'three-act')).toEqual(TYPICAL_TENSION['three-act']);
    expect(peakIndex([10, 90, 30])).toBe(1);
  });

  it('起伏を15以上動かした、中身のある段階だけを書き直しの対象にする', () => {
    const p = project({ ki: 'a', sho: '', ten: 'c', tension: { kishotenketsu: [60, 90, 92, 40] } });
    expect(tensionShifts(p, 'kishotenketsu').map(x => [x.key, x.up])).toEqual([['ki', true]]);
  });

  it('枠組みを移すとき、どの段階も最低1つは元の段階から受け取る', () => {
    const ks = stagesOf('kishotenketsu');
    const three = stagesOf('three-act');
    const hj = stagesOf('heroes-journey');
    expect(mapStages(ks, three).map(a => a.map(x => x.key))).toEqual([['ki', 'sho'], ['sho', 'ten'], ['ten', 'ketsu']]);
    const m = mapStages(three, hj);
    expect(m).toHaveLength(8);
    expect(m.every(a => a.length >= 1)).toBe(true);
    expect(m[0][0].key).toBe('act1');
    expect(m[7][0].key).toBe('act3');
  });

  it('ほかの枠組みに内容があるかを見る', () => {
    const p = project({ act2: '中盤' });
    expect(hasContent(p, 'three-act')).toBe(true);
    expect(hasContent(p, 'kishotenketsu')).toBe(false);
  });

  it('AIの返事を段階ごとに読む（ラベルの揺れを許す）', () => {
    const raw = '```json\n{"起（導入）": "はじまり", "承": "なか", "転（転換）": "", "結": "おわり", "余計": "x"}\n```';
    expect(readStageFields(raw, stagesOf('kishotenketsu'))).toEqual({ ki: 'はじまり', sho: 'なか', ketsu: 'おわり' });
    expect(readStageFields('JSONではない', stagesOf('kishotenketsu'))).toEqual({});
    expect(parseStageText('{"text": " 案です "}')).toBe('案です');
    expect(parseStageText('そのままの本文')).toBe('そのままの本文');
  });

  it('一貫性の指摘を段階に結びつける', () => {
    const raw = JSON.stringify({ issues: [{ stage: '承', issue: '動機が弱い', suggestion: '一言足す' }, { stage: '', issue: '全体が長い' }, '文字列だけ', { stage: '転' }] });
    expect(parseCheck(raw, stagesOf('kishotenketsu'))).toEqual([
      { key: 'sho', issue: '動機が弱い', suggestion: '一言足す' },
      { key: null, issue: '全体が長い', suggestion: '' },
      { key: null, issue: '文字列だけ', suggestion: '' },
    ]);
    expect(parseCheck('{"issues": []}', stagesOf('kishotenketsu'))).toEqual([]);
    expect(parseCheck('壊れた', stagesOf('kishotenketsu'))).toBeNull();
  });

  it('プロンプトに前提・今の構成・依頼が入る', () => {
    const p = project({ ki: '手紙を託される' });
    const st = buildStagePrompt(p, 'kishotenketsu', 'ketsu', 'fromEnding');
    expect(st).toContain('街に星を返す');
    expect(st).toContain('【起】手紙を託される');
    expect(st).toContain('{"text"');
    expect(buildStagePrompt(p, 'kishotenketsu', 'sho', 'tension', { up: true, level: 80 })).toContain('80/100');
    expect(buildPlanPrompt(p, 'kishotenketsu', true)).toContain('逆算');
    expect(buildPlanPrompt(project({ ending: '' }), 'kishotenketsu', true)).not.toContain('逆算して各段階');
    expect(buildMigrationPrompt(p, 'kishotenketsu', 'three-act')).toContain('第1幕 導入 ← 起・承');
  });

  it('構成案を入れると枠組みが切り替わり、案のない段階とほかの枠組みは残る', () => {
    const p = project({ ki: '元', ketsu: '元の結', act1: '三幕の内容' });
    const next = applyPlotPlan(p, 'kishotenketsu', { ki: '新' }).plot!;
    expect(next.ki).toBe('新');
    expect(next.ketsu).toBe('元の結');
    expect(next.act1).toBe('三幕の内容');
    expect(applyPlotPlan(p, 'three-act', { act2: 'x' }).plot!.structure).toBe('three-act');
  });
});
