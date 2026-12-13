import { describe, it, expect, beforeEach } from 'vitest';
import { createSampleProject } from '../../data/sampleProject';
import type { Project } from '../../types/project/project';
import { stationNudges, visibleNudges, loadDismissed, saveDismissed, MAX_NUDGES } from '../../components/station/nudges';

const base = (): Project => {
  const p = createSampleProject();
  p.relationships = [];
  p.foreshadowings = [];
  p.consistencyReports = [];
  p.evaluations = [];
  return p;
};

describe('編集者の付箋', () => {
  beforeEach(() => localStorage.clear());

  it('人物が2人以上いて相関図が空なら、キャラクターの駅で相関図を勧める', () => {
    const p = base();
    expect(p.characters.length).toBeGreaterThanOrEqual(2);
    const n = stationNudges('character', p);
    expect(n[0]).toMatchObject({ id: 'character:rel', action: { kind: 'tool', tool: 'relationships' } });
  });

  it('回収章のない伏線は章立てと執筆の駅で知らせ、伏線が変わると別の付箋になる', () => {
    const p = base();
    const now = new Date();
    p.foreshadowings = [{ id: 'f1', title: '鍵', description: '', importance: 'high', status: 'planted', category: 'plot', points: [], createdAt: now, updatedAt: now }];
    expect(stationNudges('chapter', p)[0]).toMatchObject({ id: 'fore:f1', text: '伏線「鍵」の回収章がまだ決まっていません' });
    p.foreshadowings.push({ ...p.foreshadowings[0], id: 'f2', title: '歌' });
    expect(stationNudges('draft', p)[0]).toMatchObject({ id: 'fore:f1,f2', text: '伏線「鍵」ほか1件の回収章がまだ決まっていません' });
  });

  it('執筆の駅では草案がそろうと整合性の点検と分析を勧め、表示は最大2枚', () => {
    const p = base();
    const all = stationNudges('draft', p).map(n => n.id);
    expect(all).toEqual(['cg:first', 'draft:review']);
    expect(visibleNudges('draft', p, new Set()).length).toBeLessThanOrEqual(MAX_NUDGES);
  });

  it('閉じた付箋は作品ごとに覚えておき、出さない', () => {
    const p = base();
    saveDismissed(p.id, new Set(['cg:first']));
    const dismissed = loadDismissed(p.id);
    expect(visibleNudges('draft', p, dismissed).map(n => n.id)).toEqual(['draft:review']);
    expect(loadDismissed('other').size).toBe(0);
  });
});
