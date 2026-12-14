import { describe, it, expect } from 'vitest';
import type { Project } from '../../types/project/project';
import { computeProjectQualityMetrics } from '../../services/metrics/projectMetrics';
import {
  buildFindings,
  chaptersMentioned,
  compareWeaknesses,
  counts,
  evaluationTarget,
  flatRuns,
  median,
  prescription,
  previousOf,
  samePoint,
  summaryLine,
} from '../../components/station/reviewModel';

const body = (n: number, extra = '') => `${extra}ユイは坂を下りて港へ向かった。${'風が吹いた。灯台の光が回る。'.repeat(n)}`;
const ch = (id: string, title: string, draft: string) => ({ id, title, summary: '', draft, characters: [] });

const project = (extra: Partial<Project> = {}): Project =>
  ({
    id: 'p', title: '星降る街', synopsis: 'あらすじの文', characters: [],
    chapters: [
      ch('c1', '星の消える夜', body(60)),
      ch('c2', '郵便局長', body(60)),
      ch('c3', '父の筆跡', body(60, 'まるで夢のようだった。まるで嘘のようだった。まるで星のようだった。まるで海のようだった。')),
      ch('c4', '灯台の下', body(60)),
      ch('c5', '星になる', body(10)),
    ],
    plot: {},
    ...extra,
  }) as unknown as Project;

const run = (p: Project, marks?: Record<string, string>) => buildFindings(p, computeProjectQualityMetrics(p.chapters), marks);

describe('reviewModel', () => {
  it('median と flatRuns', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(flatRuns([10, 40, 42, 45, 41, 80, 20])).toEqual([[1, 4]]);
    expect(flatRuns([10, 40, null, 42, 45, 44])).toEqual([[3, 5]]);
    expect(flatRuns([10, 30, 50])).toEqual([]);
  });

  it('結末の章が短いと要処置、決まり文句の多い章は経過観察（どちらもAIなし）', () => {
    const fs = run(project());
    const len = fs.find(f => f.id === 'len:c5');
    expect(len?.sev).toBe('fix');
    expect(len?.ai).toBe(false);
    const slop = fs.find(f => f.id === 'slop:c3');
    expect(slop?.sev).toBe('watch');
    expect(slop?.body).toContain('まるで〜のよう');
  });

  it('整合性の開いている指摘だけ。high は要処置', () => {
    const p = project({
      consistencyReports: [
        { id: 'old', createdAt: new Date('2026-12-01'), targetChapterIds: [], categories: [], issues: [{ id: 'x', chapterId: 'c1', chapterTitle: '', category: 'appearance', severity: 'high', quote: 'q', description: '古い', evidence: '', status: 'open' }] },
        { id: 'new', createdAt: new Date('2026-12-12'), targetChapterIds: [], categories: [], issues: [
          { id: 'i1', chapterId: 'c3', chapterTitle: '', category: 'appearance', severity: 'high', quote: 'ユイは左手で封を切った', description: '左手を怪我している', evidence: '', status: 'open' },
          { id: 'i2', chapterId: 'c2', chapterTitle: '', category: 'address', severity: 'low', quote: 'q', description: '呼び方', evidence: '', status: 'open' },
          { id: 'i3', chapterId: 'c2', chapterTitle: '', category: 'address', severity: 'high', quote: 'q', description: '済', evidence: '', status: 'resolved' },
        ] },
      ],
    } as Partial<Project>);
    const fs = run(p).filter(f => f.id.startsWith('cons:'));
    expect(fs.map(f => [f.id, f.sev, f.title])).toEqual([
      ['cons:i1', 'fix', '第3章：容姿・特徴の食い違い'],
      ['cons:i2', 'watch', '第2章：呼称の食い違い'],
    ]);
    expect(fs[0].source).toBe('整合性の点検（12/12）');
  });

  it('伏線：予定の章を書いたのに回収がなければ要処置。回収済みは良好にまとめる', () => {
    const fsd = (id: string, status: string, plan?: string, extra = {}) => ({ id, title: id, description: '', importance: 'medium', status, category: 'plot', points: [{ id: 'pt', chapterId: 'c1', type: 'plant', description: '', createdAt: new Date() }], plannedPayoffChapterId: plan, createdAt: new Date(), updatedAt: new Date(), ...extra });
    const p = project({ foreshadowings: [fsd('手紙', 'planted', 'c4'), fsd('鍵', 'resolved', 'c2'), fsd('傷', 'planted', undefined, { importance: 'high' }), fsd('未定', 'planted', 'c9')] } as Partial<Project>);
    const fs = run(p).filter(f => f.id.startsWith('fs:'));
    expect(fs.map(f => [f.id, f.sev])).toEqual([['fs:手紙', 'fix'], ['fs:傷', 'watch'], ['fs:summary', 'good']]);
    expect(fs[0].chapterIds).toEqual(['c1', 'c4']);
  });

  it('感情マップの平らな所と山場', () => {
    const em = (id: string, score: number, pace: number) => ({ id, chapterId: id, emotions: {}, overallScore: score, complexity: 0, pace, immersionScore: 0, analyzedAt: new Date('2026-12-11'), analyzedBy: 'ai', confidence: 80 });
    const p = project({ emotionMap: { projectId: 'p', chapters: [em('c1', -20, 30), em('c2', 30, 40), em('c3', 32, 45), em('c4', 35, 90), em('c5', 60, 50)], transitions: [] } } as unknown as Partial<Project>);
    const fs = run(p);
    expect(fs.find(f => f.id === 'flat:c2')?.title).toBe('第2〜4章で起伏が平ら');
    expect(fs.find(f => f.id === 'peak')).toMatchObject({ sev: 'good', title: '山場は第4章で、後半に置けている' });
  });

  it('講評は見方ごとの最新だけ。「直した」印で処方から外れる', () => {
    const ev = (id: string, date: string, weaknesses: string[]) => ({ id, date: new Date(date), mode: 'structure', targetType: 'whole-story', score: 3, summary: '', strengths: [], weaknesses, improvements: [], detailedAnalysis: '' });
    const p = project({ evaluations: [ev('e1', '2026-12-08', ['古い指摘']), ev('e2', '2026-12-10', ['第2〜3章で郵便局長の動機が見えない', '結末が急ぎ足'])] } as unknown as Partial<Project>);
    const fs = run(p).filter(f => f.part === 'critique');
    expect(fs.map(f => f.title)).toEqual(['第2〜3章で郵便局長の動機が見えない', '結末が急ぎ足']);
    expect(fs[0].chapterIds).toEqual(['c2', 'c3']);
    const marked = run(p, { 'eval:e2:0': '2026-12-14' });
    expect(marked.find(f => f.id === 'eval:e2:0')?.done).toBe(true);
    expect(prescription(p, marked).some(f => f.id === 'eval:e2:0')).toBe(false);
    expect(counts(marked).done).toBe(1);
    expect(previousOf(p, p.evaluations![1])?.id).toBe('e1');
  });

  it('処方は要処置から、章の順。一言の要約', () => {
    const p = project();
    const fs = run(p);
    const order = prescription(p, fs);
    expect(order[0].sev).toBe('fix');
    expect(summaryLine(p, fs)).toMatch(/^要処置が1件、経過観察が\d+件。いちばん先に直したいのは「結末の第5章が短い/);
  });

  it('chaptersMentioned は 第N章・範囲・全角・題を拾う', () => {
    const p = project();
    expect(chaptersMentioned(p, '第１章と第4〜5章')).toEqual(['c1', 'c4', 'c5']);
    expect(chaptersMentioned(p, '「郵便局長」の場面')).toEqual(['c2']);
    expect(chaptersMentioned(p, '第99章')).toEqual([]);
  });

  it('講評を前回と比べる', () => {
    expect(samePoint('郵便局長の動機が最後まで見えない', '郵便局長の動機が見えにくい')).toBe(true);
    expect(samePoint('結末が急ぎ足', '第3章の文体が硬い')).toBe(false);
    expect(compareWeaknesses(['郵便局長の動機が最後まで見えない', '結末が急ぎ足で変化が描けていない'], ['郵便局長の動機が見えにくい', '第7章で手紙を開ける場面がない']))
      .toEqual({ gone: ['結末が急ぎ足で変化が描けていない'], kept: ['郵便局長の動機が見えにくい'], added: ['第7章で手紙を開ける場面がない'] });
  });

  it('講評に読ませる文章', () => {
    const p = project();
    expect(evaluationTarget(p, 'synopsis')).toMatchObject({ content: 'あらすじの文', type: 'synopsis' });
    expect(evaluationTarget(p, 'all').content).toContain('# 第5章 星になる');
    expect(evaluationTarget(p, 'c2')).toMatchObject({ type: 'chapter', title: '第2章 郵便局長' });
  });
});
