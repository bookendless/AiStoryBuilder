import { describe, it, expect } from 'vitest';
import { createSampleProject } from '../../data/sampleProject';
import type { Project } from '../../types/project/project';
import {
  STATIONS,
  STATION_TOOLS,
  TOOLS,
  stationOfStep,
  toolsForStation,
  lockReason,
  gateChecks,
  stationBadge,
  unplannedForeshadowings,
} from '../../components/station/stationModel';

const baseProject = (): Project => ({
  ...createSampleProject(),
  chapters: [],
  characters: [],
  foreshadowings: [],
  synopsis: '',
});

describe('物語路線図のモデル', () => {
  it('ホーム以外の全ステップがどこかの駅に属する', () => {
    for (const step of ['plot1', 'character', 'plot2', 'synopsis', 'chapter', 'draft', 'review', 'export'] as const) {
      expect(stationOfStep(step)).not.toBeNull();
    }
    expect(stationOfStep('home')).toBeNull();
    expect(stationOfStep('review')?.key).toBe('finish');
    expect(stationOfStep('export')?.key).toBe('finish');
  });

  it('駅の道具はすべて定義済みの道具を指す', () => {
    for (const s of STATIONS) {
      for (const items of Object.values(STATION_TOOLS[s.key])) {
        for (const item of items ?? []) expect(TOOLS[item.tool]).toBeDefined();
      }
    }
  });

  it('表示設定で隠した道具は駅から消え、空になった時期も出さない', () => {
    const all = toolsForStation('plot1', {});
    expect(all.map(g => g.phase)).toEqual(['before', 'during']);
    const hidden = toolsForStation('plot1', { IMAGE_BOARD: false });
    expect(hidden.map(g => g.phase)).toEqual(['during']);
  });

  it('使えない道具はいつ使えるかを理由として返す', () => {
    const p = baseProject();
    expect(lockReason('consistencyGuard', p)).toMatch('草案');
    expect(lockReason('possessionChat', p)).toMatch('キャラクター');
    expect(lockReason('glossary', p)).toBeNull();
    expect(lockReason('glossary', null)).toMatch('プロジェクト');
  });

  it('回収章も回収の記録もない伏線を章立ての駅の残りとして数える', () => {
    const p = baseProject();
    const now = new Date();
    p.chapters = [{ id: 'c1', title: '一', summary: 'あ' }];
    p.foreshadowings = [
      { id: 'f1', title: '鍵', description: '', importance: 'high', status: 'planted', category: 'plot', points: [], createdAt: now, updatedAt: now },
      { id: 'f2', title: '歌', description: '', importance: 'low', status: 'planted', category: 'plot', points: [], plannedPayoffChapterId: 'c1', createdAt: now, updatedAt: now },
      { id: 'f3', title: '傷', description: '', importance: 'low', status: 'resolved', category: 'plot', points: [], createdAt: now, updatedAt: now },
    ];
    expect(unplannedForeshadowings(p).map(f => f.id)).toEqual(['f1']);
    expect(stationBadge('chapter', p)).toBe(1);
    const gate = gateChecks('chapter', p);
    const fore = gate.find(c => c.tool === 'foreshadowings');
    expect(fore?.status).toBe('todo');
    expect(fore?.text).toBe('伏線3件のうち1件の回収章が未定');
  });

  it('執筆の駅の出口では草案のない章を知らせる', () => {
    const p = baseProject();
    p.chapters = [
      { id: 'c1', title: '一', summary: 'あ', draft: '本文' },
      { id: 'c2', title: '二', summary: 'い' },
    ];
    const gate = gateChecks('draft', p);
    expect(gate[0]).toMatchObject({ status: 'todo', text: '2章のうち1章に草案がない', step: 'draft' });
    expect(gate.some(c => c.tool === 'consistencyGuard' && c.status === 'optional')).toBe(true);
  });
});
