import { beforeEach, describe, expect, it } from 'vitest';
import { clearReadFailures, loadReadFailures, noteRaw, readFailureReport, recordReadFailure } from '../../components/station/aiReadLog';

describe('aiReadLog', () => {
  beforeEach(() => clearReadFailures());

  it('いちばん新しい返事を、読み取れなかった記録として残す（最新10件）', () => {
    noteRaw('こんにちは、JSONではない返事');
    recordReadFailure('書き出し', '読み取れませんでした');
    expect(loadReadFailures()[0]).toMatchObject({ where: '書き出し', raw: 'こんにちは、JSONではない返事' });
    for (let i = 0; i < 12; i++) recordReadFailure(`駅${i}`, 'x', `raw${i}`);
    expect(loadReadFailures()).toHaveLength(10);
    expect(loadReadFailures()[0].raw).toBe('raw11');
    expect(JSON.parse(localStorage.getItem('station-ai-read-failures') ?? '[]')).toHaveLength(10);
  });

  it('報告の文に、場所と返事が入る。空の返事は空と書く', () => {
    const f = recordReadFailure('構成・全体の案', '読み取れませんでした', '');
    const text = readFailureReport([f]);
    expect(text).toContain('構成・全体の案');
    expect(text).toContain('（空の返事）');
  });
});
