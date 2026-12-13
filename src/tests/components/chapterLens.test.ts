import { describe, it, expect } from 'vitest';
import { createSampleProject } from '../../data/sampleProject';
import type { Project } from '../../types/project/project';
import { chapterLensMarks, emotionSeries } from '../../components/station/chapterLens';

const project = (): Project => {
  const now = new Date();
  const p = createSampleProject();
  p.chapters = [
    { id: 'c1', title: '一', summary: '' },
    { id: 'c2', title: '二', summary: '' },
  ];
  p.foreshadowings = [
    {
      id: 'f1', title: '鍵', description: '', importance: 'high', status: 'planted', category: 'plot',
      points: [{ id: 'p1', chapterId: 'c1', type: 'plant', description: '', createdAt: now }],
      plannedPayoffChapterId: 'c2', createdAt: now, updatedAt: now,
    },
    {
      id: 'f2', title: '捨てた案', description: '', importance: 'low', status: 'abandoned', category: 'plot',
      points: [{ id: 'p2', chapterId: 'c1', type: 'plant', description: '', createdAt: now }],
      createdAt: now, updatedAt: now,
    },
  ];
  p.consistencyReports = [
    {
      id: 'old', createdAt: new Date('2026-01-01'), targetChapterIds: ['c1'], categories: [],
      issues: [{ id: 'i0', chapterId: 'c1', chapterTitle: '一', category: 'appearance', severity: 'high', quote: '', description: '', evidence: '', status: 'open' }],
    },
    {
      id: 'new', createdAt: new Date('2026-02-01'), targetChapterIds: ['c2'], categories: [],
      issues: [
        { id: 'i1', chapterId: 'c2', chapterTitle: '二', category: 'appearance', severity: 'high', quote: '', description: '', evidence: '', status: 'open' },
        { id: 'i2', chapterId: 'c2', chapterTitle: '二', category: 'appearance', severity: 'low', quote: '', description: '', evidence: '', status: 'resolved' },
      ],
    },
  ] as Project['consistencyReports'];
  return p;
};

describe('章立てのレンズ', () => {
  it('伏線の設置と回収予定を章に付け、破棄した伏線は出さない', () => {
    const marks = chapterLensMarks(project(), new Set(['foreshadowing']));
    expect(marks.c1).toEqual([{ kind: 'plant', label: '設置：鍵' }]);
    expect(marks.c2).toEqual([{ kind: 'plannedPayoff', label: '回収予定：鍵' }]);
  });

  it('整合性は最新のスキャンの未解決の指摘だけを数える', () => {
    const marks = chapterLensMarks(project(), new Set(['consistency']));
    expect(marks.c1).toBeUndefined();
    expect(marks.c2).toEqual([{ kind: 'issue', label: '矛盾の指摘 1件' }]);
  });

  it('選んでいないレンズの印は出さない', () => {
    expect(chapterLensMarks(project(), new Set())).toEqual({});
  });

  it('感情の分析がない章は曲線で null になる', () => {
    expect(emotionSeries(project())).toEqual([null, null]);
  });
});
