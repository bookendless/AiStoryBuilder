/**
 * キャスト表のAI。どの結果も今の設定を書き換えない（案として出し、採用したときだけ変わる）。
 * どれも押したときに1回だけ呼ぶ。画面を開き直しても送り直さない。
 */
import { useCallback } from 'react';
import { useProject } from '../../contexts/useProject';
import { useAI } from '../../contexts/useAI';
import { useGeneration } from '../../contexts/useGeneration';
import { useToast } from '../useToast';
import { aiService } from '../../services/aiService';
import { providerAcceptsMediaInput } from '../../services/providers';
import { CHARACTER_PROMPT_CAP } from '../../services/prompts/character';
import {
  CastField,
  CastGroup,
  SlotKey,
  buildCandidatePrompt,
  buildFieldsPrompt,
  buildRelPrompt,
  buildVoicePrompt,
  parseCandidates,
  parseFields,
  parseRelProposals,
  parseVoice,
  relCount,
  relPairs,
} from './castModel';
import { updateCastTemp } from './castStore';

export const castTaskKey = (pid: string, key: string) => `${pid}:cast:${key}`;
export const fieldTask = (charId: string, field: CastField) => `field:${charId}:${field}`;

export function useCastAI() {
  const { currentProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { showError, showSuccess } = useToast();
  const pid = currentProject?.id ?? '';

  /** 画像を送れるAIか（ローカルAIとサブスク枠は画像を受け付けない） */
  const canSendImage = settings.provider !== 'local' && providerAcceptsMediaInput(settings.provider);

  const call = useCallback(async (prompt: string, signal: AbortSignal, image?: string) => {
    const res = await aiService.generateContent({
      prompt,
      type: 'character',
      settings,
      signal,
      image,
      maxPromptLength: CHARACTER_PROMPT_CAP,
      projectId: currentProject?.id,
      purpose: 'setting',
    });
    if (res.error) throw new Error(res.error);
    return res.content ?? '';
  }, [settings, currentProject?.id]);

  const guard = useCallback(() => {
    if (!isConfigured) {
      showError('AI設定が必要です。ヘッダーのAI設定ボタンから設定してください。');
      return false;
    }
    return !!currentProject;
  }, [isConfigured, currentProject, showError]);

  const run = useCallback(async (key: string, label: string, body: (signal: AbortSignal) => Promise<void>) => {
    if (!guard() || !currentProject) return;
    const tk = castTaskKey(currentProject.id, key);
    if (isKeyActive(tk)) return;
    const { id, signal } = startTask({ key: tk, label, step: 'character' });
    try {
      await body(signal);
    } catch (error) {
      if (!signal.aborted) showError(error instanceof Error ? error.message : 'AIの案を作れませんでした');
    } finally {
      completeTask(id);
    }
  }, [guard, currentProject, isKeyActive, startTask, completeTask, showError]);

  /** 役まわり・列に合う人物の候補 */
  const suggest = useCallback((want: { slot?: SlotKey; group?: CastGroup }) => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    const key = want.slot ? `slot:${want.slot}` : `group:${want.group ?? 'side'}`;
    return run(key, '人物の候補を考えています', async signal => {
      const list = parseCandidates(await call(buildCandidatePrompt(project, want), signal));
      if (signal.aborted) return;
      if (!list) { showError('AIの返事から人物を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, cands: { ...prev.cands, [key]: list } }));
    });
  }, [currentProject, run, call, showError]);

  /**
   * 1人の欄の案。image が true なら画像を添えて外見を読み取る（画像を送れるAIのときだけ）
   */
  const proposeFields = useCallback((charId: string, fields: CastField[], opts: { image?: boolean } = {}) => {
    const project = currentProject;
    const c = project?.characters.find(x => x.id === charId);
    if (!project || !c || !fields.length) return Promise.resolve();
    const withImage = !!opts.image && !!c.image && canSendImage;
    if (opts.image && !withImage) {
      showError('いまのAIは画像を受け付けません（ローカルAI・サブスク枠）。AI設定で画像を送れるAPIを選ぶと使えます。');
      return Promise.resolve();
    }
    const key = fields.length === 1 ? fieldTask(charId, fields[0]) : `fields:${charId}`;
    return run(key, withImage ? '画像から外見を読み取っています' : `${c.name || '人物'}の設定を考えています`, async signal => {
      const got = parseFields(await call(buildFieldsPrompt(project, c, fields, withImage), signal, withImage ? c.image : undefined), fields);
      if (signal.aborted) return;
      if (!got) { showError('AIの返事を読み取れませんでした。もう一度試してください。'); return; }
      const note = withImage ? '画像から' : 'AIの案';
      updateCastTemp(project.id, prev => {
        const mine = { ...(prev.fields[charId] ?? {}) };
        for (const [f, text] of Object.entries(got)) mine[f as CastField] = { text: text as string, note };
        return { ...prev, fields: { ...prev.fields, [charId]: mine } };
      });
    });
  }, [currentProject, canSendImage, run, call, showError]);

  /** 声の聞き比べ（全員ぶんを1回で） */
  const compareVoices = useCallback((question: string) => {
    const project = currentProject;
    if (!project || project.characters.length < 2 || !question.trim()) return Promise.resolve();
    return run('voice', '声の聞き比べをしています', async signal => {
      const answers = parseVoice(await call(buildVoicePrompt(project, question.trim()), signal), project.characters);
      if (signal.aborted) return;
      if (!answers) { showError('AIの返事を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, voice: { question: question.trim(), answers } }));
    });
  }, [currentProject, run, call, showError]);

  /** 関係のない人について、関係の案 */
  const proposeRels = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    const pairs = relPairs(project);
    const lonely = project.characters.filter(c => !relCount(pairs, c.id));
    if (!lonely.length || project.characters.length < 2) {
      showSuccess('関係のない人物はいません');
      return Promise.resolve();
    }
    return run('rels', '関係の案を考えています', async signal => {
      const list = parseRelProposals(await call(buildRelPrompt(project, lonely), signal), project.characters);
      if (signal.aborted) return;
      if (!list) { showError('AIの返事から関係を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, rels: list }));
    });
  }, [currentProject, run, call, showError, showSuccess]);

  const busy = (key: string) => !!pid && isKeyActive(castTaskKey(pid, key));

  return { suggest, proposeFields, compareVoices, proposeRels, busy, canSendImage };
}
