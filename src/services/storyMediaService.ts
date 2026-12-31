/**
 * 音声（と画像）から物語プロジェクトの提案を作る。
 *
 * 音声を直接聴けるモデルにはそのまま渡し、聴けないモデルには文字起こしした文章を渡す。
 * 文字起こしに別の会社のAPIを使う場合は音声の送信先が増えるため、必ず利用者に選んでもらう。
 */

import type { AISettings } from '../types/ai';
import { modelAcceptsAudio } from '../utils/modelCapabilities';
import { parseStoryProposal, validateStoryProposal, StoryProposal } from '../utils/storyProposalParser';
import { aiService } from './aiService';
import { MEDIA_PROMPT_CAP } from './prompts/media';
import { getDefaultModelId, getMaxOutputTokens, providerAcceptsMediaInput, providerRequiresApiKey } from './providers';
import { resolveLocalPromptLimit } from './providers/local';

export const TRANSCRIBERS = [
  { id: 'openai', name: 'OpenAI' },
  { id: 'gemini', name: 'Google Gemini' },
  { id: 'grok', name: 'xAI Grok' },
] as const;
export type TranscriberId = typeof TRANSCRIBERS[number]['id'];

export type AudioRoute =
  /** 選択中のモデルが音声を直接聴く */
  | { kind: 'direct' }
  /** 選択中のプロバイダー自身の文字起こしAPIを使う */
  | { kind: 'transcribe'; transcriber: TranscriberId }
  /** 別のプロバイダーで文字起こしする。candidates は APIキーを設定済みのもの */
  | { kind: 'choose'; candidates: TranscriberId[] };

export const resolveAudioRoute = (settings: AISettings): AudioRoute => {
  if (modelAcceptsAudio(settings.model, settings.provider)) return { kind: 'direct' };
  if (settings.provider === 'openai' || settings.provider === 'grok') {
    return { kind: 'transcribe', transcriber: settings.provider };
  }
  return { kind: 'choose', candidates: TRANSCRIBERS.map(t => t.id).filter(id => !!settings.apiKeys?.[id]) };
};

/** ブラウザやOSで揺れる MIME タイプ（audio/x-m4a 等）に頼らず、拡張子を優先して決める */
const audioMimeType = (file: File): string => {
  if (/\.wav$/i.test(file.name) || /wav/.test(file.type)) return 'audio/wav';
  if (/\.m4a$/i.test(file.name) || /m4a|mp4/.test(file.type)) return 'audio/mp4';
  return 'audio/mpeg';
};

const toAudioDataUrl = async (file: File): Promise<string> => {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return `data:${audioMimeType(file)};base64,${dataUrl.slice(dataUrl.indexOf(',') + 1)}`;
};

const transcribe = async (file: File, settings: AISettings, transcriber: TranscriberId): Promise<string> => {
  const apiKey = settings.apiKeys?.[transcriber] || (settings.provider === transcriber ? settings.apiKey : '');
  if (!apiKey) throw new Error('AI設定でAPIキーを設定してください。');
  if (transcriber !== 'gemini') return aiService.transcribeAudio(file, apiKey, transcriber);

  const model = getDefaultModelId('gemini');
  const response = await aiService.generateContent({
    prompt: '添付した音声を、話されている言語のまま一字一句文字起こししてください。音楽や環境音は（　）で短く書き添えてください。文字起こし以外の説明は書かないでください。',
    systemPrompt: 'あなたは正確な文字起こしの担当者です。聞こえた内容だけを書き、創作や要約はしません。',
    settings: { ...settings, provider: 'gemini', model, apiKey, temperature: 0, maxTokens: getMaxOutputTokens('gemini', model) },
    type: 'draft', // 応答を加工せず、そのまま受け取るため
    audio: await toAudioDataUrl(file),
    timeout: 180000,
  });
  if (response.error) throw new Error(`音声の文字起こしに失敗しました: ${response.error}`);
  return response.content.trim();
};

const buildMediaPrompt = (
  settings: AISettings,
  type: 'audioToStory' | 'audioImageToStory',
  customPrompt: string,
  transcript?: string,
): string => {
  const build = (text?: string) => aiService.buildPrompt(type, 'analyze', {
    customPrompt: customPrompt.trim() ? `\n【ユーザーからの追加指示】\n${customPrompt}\n` : '',
    audioSource: text === undefined
      ? '【音声】\n添付した音声ファイルを直接聴いて分析してください。'
      : `【音声の文字起こし（ここから）】\n${text}\n【音声の文字起こし（ここまで）】`,
  });
  if (transcript === undefined) return build();

  const prompt = build(transcript);
  if (settings.provider !== 'local') return prompt;
  // ローカルLLMは送信時に末尾から切り詰められ、出力形式の指示が消える。先に文字起こしの方を縮める
  const limit = resolveLocalPromptLimit(settings);
  if (prompt.length <= limit) return prompt;
  window.dispatchEvent(new CustomEvent('ai:prompt-truncated', {
    detail: { originalLength: prompt.length, maxLength: limit, adjustable: true },
  }));
  // buildPrompt は長い変数を途中で縮めるため、prompt.length からの逆算ではなく残り枠で切る
  return build(transcript.slice(0, Math.max(0, limit - build('').length)));
};

export interface StoryFromAudioOptions {
  settings: AISettings;
  audioFile: File;
  /** 圧縮済み画像の data URL。渡すと音声と画像を合わせて分析する */
  image?: string;
  customPrompt: string;
  /** resolveAudioRoute が 'choose' のときに利用者が選んだ文字起こし先 */
  transcriber?: TranscriberId;
  onProgress: (message: string) => void;
}

export async function createStoryFromAudio(options: StoryFromAudioOptions): Promise<StoryProposal> {
  const { settings, audioFile, image, customPrompt, onProgress } = options;
  if (image && !providerAcceptsMediaInput(settings.provider)) {
    throw new Error('選択中のプロバイダー（サブスクリプション）は画像の入力に対応していません。AI設定で APIキーのプロバイダーかローカルLLMを選んでください。');
  }
  if (providerRequiresApiKey(settings.provider) && !(settings.apiKeys?.[settings.provider] || settings.apiKey)) {
    throw new Error('AI設定でAPIキーを設定してください。');
  }

  const route = resolveAudioRoute(settings);
  const type = image ? 'audioImageToStory' : 'audioToStory';
  let audio: string | undefined;
  let transcript: string | undefined;
  if (route.kind === 'direct') {
    audio = await toAudioDataUrl(audioFile);
  } else {
    const transcriber = route.kind === 'transcribe' ? route.transcriber : options.transcriber;
    if (!transcriber) throw new Error('音声の文字起こしに使うAIを選んでください。');
    onProgress('音声をテキストに変換中...');
    transcript = await transcribe(audioFile, settings, transcriber);
    if (!transcript) throw new Error('音声の文字起こし結果が空です。音声が含まれているか確認してください。');
  }

  onProgress('物語を生成中...');
  const response = await aiService.generateContent({
    prompt: buildMediaPrompt(settings, type, customPrompt, transcript),
    settings,
    type,
    image,
    audio,
    timeout: 180000,
    maxPromptLength: MEDIA_PROMPT_CAP,
  });
  if (response.error) throw new Error(response.error);

  const proposal = parseStoryProposal(response.content);
  if (!proposal) throw new Error('プロジェクト提案の解析に失敗しました');
  const validation = validateStoryProposal(proposal);
  if (!validation.valid) {
    throw new Error(`プロジェクト提案の検証に失敗しました: ${validation.errors.join(', ')}`);
  }
  return proposal;
}
