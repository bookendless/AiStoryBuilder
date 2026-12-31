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
import { extractCharactersFromContent } from '../../utils/characterParser';
import { CHARACTER_GENERATION } from '../../constants/character';
import { guessGroup } from './castModel';
import { noteRaw, useReadFailure } from './aiReadLog';

export const castTaskKey = (pid: string, key: string) => `${pid}:cast:${key}`;
export const fieldTask = (charId: string, field: CastField) => `field:${charId}:${field}`;

export function useCastAI() {
  const { currentProject } = useProject();
  const { settings, isConfigured } = useAI();
  const { startTask, completeTask, isKeyActive } = useGeneration();
  const { showError, showSuccess } = useToast();
  const readFailed = useReadFailure('キャラクター');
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
    const out = res.content ?? '';
    noteRaw(out);
    return out;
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
      if (!list) { readFailed('AIの返事から人物を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, cands: { ...prev.cands, [key]: list } }));
    });
  }, [currentProject, run, call, readFailed]);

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
      if (!got) { readFailed('AIの返事を読み取れませんでした。もう一度試してください。'); return; }
      const note = withImage ? '画像から' : 'AIの案';
      updateCastTemp(project.id, prev => {
        const mine = { ...(prev.fields[charId] ?? {}) };
        for (const [f, text] of Object.entries(got)) mine[f as CastField] = { text: text as string, note };
        return { ...prev, fields: { ...prev.fields, [charId]: mine } };
      });
    });
  }, [currentProject, canSendImage, run, call, showError, readFailed]);

  /** 声の聞き比べ（全員ぶんを1回で） */
  const compareVoices = useCallback((question: string) => {
    const project = currentProject;
    if (!project || project.characters.length < 2 || !question.trim()) return Promise.resolve();
    return run('voice', '声の聞き比べをしています', async signal => {
      const answers = parseVoice(await call(buildVoicePrompt(project, question.trim()), signal), project.characters);
      if (signal.aborted) return;
      if (!answers) { readFailed('AIの返事を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, voice: { question: question.trim(), answers } }));
    });
  }, [currentProject, run, call, readFailed]);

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
      if (!list) { readFailed('AIの返事から関係を読み取れませんでした。もう一度試してください。'); return; }
      updateCastTemp(project.id, prev => ({ ...prev, rels: list }));
    });
  }, [currentProject, run, call, showSuccess, readFailed]);

  /**
   * 作品の情報から、主人公を含めた主要な人物をまとめて作る（旧画面の「自動生成（一括作成）」と同じ頼み方）。
   * 結果は候補として出し、加えた人だけ入る。
   */
  const bulkCreate = useCallback(() => {
    const project = currentProject;
    if (!project) return Promise.resolve();
    return run('bulk', '主要な人物をまとめて作っています', async signal => {
      const plot = project.plot ?? ({} as typeof project.plot);
      const prompt = aiService.buildPrompt('character', 'create', {
        title: project.title || '未設定',
        theme: project.theme || project.projectTheme || '未設定',
        description: project.description || '未設定',
        mainGenre: project.mainGenre || project.genre || '未設定',
        subGenre: project.subGenre || '未設定',
        targetReader: project.targetReader || '未設定',
        plotTheme: plot.theme || '',
        plotSetting: plot.setting || '',
        plotHook: plot.hook || '',
        protagonistGoal: plot.protagonistGoal || '',
        mainObstacle: plot.mainObstacle || '',
        role: '主要キャラクター',
        synopsis: project.synopsis || '',
      });
      const content = await call(prompt, signal);
      if (signal.aborted) return;
      const preferred = ['openai', 'claude', 'gemini'].includes(settings.provider) ? 'json' : 'text';
      const parsed = extractCharactersFromContent(content, CHARACTER_GENERATION.PARSING_MAX, preferred);
      const taken = new Set(project.characters.map(c => c.name.trim()).filter(Boolean));
      const list = parsed.characters
        .filter(c => c.name?.trim() && !taken.has(c.name.trim()))
        .map(c => ({
          name: c.name.trim(), role: c.role ?? '', appearance: c.appearance ?? '', personality: c.personality ?? '',
          background: c.background ?? '', speechStyle: c.speechStyle ?? '', reason: '', group: guessGroup(c.role),
        }));
      if (!list.length) {
        if (parsed.characters.length) showError('作った人物は、もういる人と名前が同じでした。'); else readFailed('AIの返事から人物を読み取れませんでした。もう一度試してください。');
        return;
      }
      updateCastTemp(project.id, prev => ({ ...prev, cands: { ...prev.cands, bulk: list } }));
    });
  }, [currentProject, run, call, settings.provider, showError, readFailed]);

  const busy = (key: string) => !!pid && isKeyActive(castTaskKey(pid, key));

  return { suggest, proposeFields, compareVoices, proposeRels, bulkCreate, busy, canSendImage };
}
