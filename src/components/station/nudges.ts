/**
 * 新UIの「編集者の付箋」。作品の状態から、いま使うと効く道具を知らせる。
 * 判定は作品データだけで行い、AIは呼ばない。1つの駅に出すのは最大2枚。
 */
import type { Project } from '../../types/project/project';
import type { Step } from '../../types/common';
import {
  StationKey,
  ToolId,
  unplannedForeshadowings,
  chaptersWithoutNarrativeState,
  openConsistencyIssues,
} from './stationModel';

export type NudgeAction =
  | { kind: 'tool'; tool: ToolId }
  | { kind: 'narrative'; chapterId: string }
  | { kind: 'step'; step: Step };

export interface Nudge {
  /** 閉じた付箋を覚えておくための鍵。状態が変わると別の鍵になり、また出る */
  id: string;
  text: string;
  actionLabel: string;
  action: NudgeAction;
}

export const MAX_NUDGES = 2;

const chapterNo = (p: Project, id: string) => p.chapters.findIndex(c => c.id === id) + 1;

export function stationNudges(key: StationKey, p: Project): Nudge[] {
  const list: Nudge[] = [];
  const hasDraft = p.chapters.some(c => !!c.draft?.trim());

  switch (key) {
    case 'plot1':
      if (!(p.worldSettings?.length) && p.plot.setting?.trim()) {
        list.push({ id: 'plot1:world', text: '舞台が決まりました。世界観の基盤を作っておくと、以後の生成が設定に沿います', actionLabel: '世界観を開く', action: { kind: 'tool', tool: 'worldSettings' } });
      }
      break;
    case 'character':
      if (p.characters.length >= 2 && !(p.relationships?.length)) {
        list.push({ id: 'character:rel', text: `人物が${p.characters.length}人になりました。相関図で関係と呼び方を決めましょう`, actionLabel: '相関図を開く', action: { kind: 'tool', tool: 'relationships' } });
      }
      break;
    case 'synopsis':
      if (p.synopsis.trim() && !(p.foreshadowings?.length)) {
        list.push({ id: 'synopsis:fore', text: 'あらすじができました。伏線の候補を拾っておくと、章立てで回収章を決められます', actionLabel: '伏線を開く', action: { kind: 'tool', tool: 'foreshadowings' } });
      }
      break;
    case 'chapter':
    case 'draft': {
      const un = unplannedForeshadowings(p);
      if (un.length) {
        const more = un.length > 1 ? `ほか${un.length - 1}件` : '';
        list.push({ id: `fore:${un.map(f => f.id).join(',')}`, text: `伏線「${un[0].title}」${more}の回収章がまだ決まっていません`, actionLabel: '回収章を決める', action: { kind: 'tool', tool: 'foreshadowings' } });
      }
      if (key === 'chapter' && !(p.foreshadowings?.length) && p.chapters.length >= 3) {
        list.push({ id: 'chapter:fore', text: '章が揃ってきました。伏線を登録すると、設置章と回収章を章立てに重ねて見られます', actionLabel: '伏線を開く', action: { kind: 'tool', tool: 'foreshadowings' } });
      }
      if (key === 'draft') {
        const pending = chaptersWithoutNarrativeState(p);
        if (pending.length) {
          const c = pending[0];
          list.push({ id: `state:${c.id}`, text: `第${chapterNo(p, c.id)}章の物語状態が未確定です。確定すると次の章の生成に引き継がれます`, actionLabel: '確定する', action: { kind: 'narrative', chapterId: c.id } });
        }
        const issues = openConsistencyIssues(p);
        if (issues.length) {
          list.push({ id: `cg:${issues.map(i => i.id).join(',')}`, text: `整合性ガードの指摘が${issues.length}件残っています`, actionLabel: '指摘を見る', action: { kind: 'tool', tool: 'consistencyGuard' } });
        } else if (hasDraft && !(p.consistencyReports?.length)) {
          list.push({ id: 'cg:first', text: '草案のある章ができました。整合性ガードで容姿・口調・呼称の矛盾を点検できます', actionLabel: '点検する', action: { kind: 'tool', tool: 'consistencyGuard' } });
        }
        if (p.chapters.length > 0 && p.chapters.every(c => !!c.draft?.trim()) && !(p.evaluations?.length)) {
          list.push({ id: 'draft:review', text: '全章の草案が揃いました。分析の駅でAI評価を受けられます', actionLabel: '分析の駅へ', action: { kind: 'step', step: 'review' } });
        }
      }
      break;
    }
    case 'review':
    case 'export':
      break;
  }
  return list;
}

const STORAGE_PREFIX = 'station-nudges-dismissed:';

export function loadDismissed(projectId: string): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + projectId);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveDismissed(projectId: string, ids: Set<string>): void {
  try {
    // 古い鍵が溜まり続けないよう、新しいものから100件だけ残す
    localStorage.setItem(STORAGE_PREFIX + projectId, JSON.stringify([...ids].slice(-100)));
  } catch {
    // 保存できなくても、この画面の間は閉じたままにする
  }
}

export function visibleNudges(key: StationKey, p: Project, dismissed: Set<string>): Nudge[] {
  return stationNudges(key, p).filter(n => !dismissed.has(n.id)).slice(0, MAX_NUDGES);
}
