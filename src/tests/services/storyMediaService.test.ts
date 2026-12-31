import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpService } from '../../services/httpService';
import { createStoryFromAudio, resolveAudioRoute } from '../../services/storyMediaService';
import type { AISettings } from '../../types/ai';

vi.mock('../../services/httpService', () => ({
  httpService: { post: vi.fn(), postStream: vi.fn(), postFormData: vi.fn() },
}));
vi.mock('../../utils/securityUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/securityUtils')>();
  return { ...actual, decryptApiKeyAsync: vi.fn(async (key: string) => key) };
});

const settingsFor = (provider: string, model: string, keys: string[], extra: Partial<AISettings> = {}): AISettings => ({
  provider, model, temperature: 0.7, maxTokens: 4000,
  apiKeys: Object.fromEntries(keys.map(k => [k, `${k}-key`])),
  ...extra,
});
const STORY = JSON.stringify({ title: '海の声', theme: '再生', mainGenre: 'SF', targetReader: '全年齢', description: '説明', synopsis: 'あらすじ' });
const IMAGE = 'data:image/png;base64,AAAA';
const reply = (data: unknown) => ({ status: 200, data }) as Awaited<ReturnType<typeof httpService.post>>;
const m4a = () => new File(['abc'], 'memo.m4a', { type: 'audio/x-m4a' });
const run = (settings: AISettings, extra: Partial<Parameters<typeof createStoryFromAudio>[0]> = {}) =>
  createStoryFromAudio({ settings, audioFile: m4a(), customPrompt: '', onProgress: () => {}, ...extra });
const call = (i = 0) => {
  const [url, body] = vi.mocked(httpService.post).mock.calls[i];
  return { url, json: JSON.stringify(body) };
};

describe('音声の扱い方', () => {
  it.each([
    ['gemini', 'gemini-4-neon', { kind: 'direct' }],
    ['gemini', 'gemini-helium', { kind: 'direct' }],
    ['gemini', 'gemini-3.8-flash', { kind: 'direct' }],
    ['openai', 'gpt-6.3-astra', { kind: 'direct' }],
    ['openai', 'gpt-6.2-sol', { kind: 'transcribe', transcriber: 'openai' }],
    ['grok', 'grok-4.7', { kind: 'transcribe', transcriber: 'grok' }],
    ['claude', 'claude-opus-5-5', { kind: 'choose', candidates: ['openai', 'gemini'] }],
    ['claude-cli', 'claude-opus-5-5', { kind: 'choose', candidates: ['openai', 'gemini'] }],
    ['local', 'local-model', { kind: 'choose', candidates: ['openai', 'gemini'] }],
  ])('%s / %s', (provider, model, expected) => {
    expect(resolveAudioRoute(settingsFor(provider, model, ['openai', 'gemini']))).toEqual(expected);
  });
});

describe('音声から物語を作る', () => {
  beforeEach(() => { vi.mocked(httpService.post).mockReset(); vi.mocked(httpService.postFormData).mockReset(); });

  it('Gemini: 3系以外のモデルにも音声と画像を直接渡し、M4A は audio/m4a にする', async () => {
    vi.mocked(httpService.post).mockResolvedValue(reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: STORY }] } }] }));
    expect((await run(settingsFor('gemini', 'gemini-4-neon', ['gemini']), { image: IMAGE })).title).toBe('海の声');
    expect(call().json).toContain('"mime_type":"audio/m4a","data":"YWJj"');
    expect(call().json).toContain('"mime_type":"image/png"');
    expect(call().json).not.toContain('{audioSource}');
  });

  it('GPT-6.3 Astra: Responses API へ音声と画像を渡す', async () => {
    vi.mocked(httpService.post).mockResolvedValue(reply({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: STORY }] }] }));
    expect((await run(settingsFor('openai', 'gpt-6.3-astra', ['openai']), { image: IMAGE })).title).toBe('海の声');
    expect(call().url).toMatch(/\/v1\/responses$/);
    expect(call().json).toContain('{"type":"input_audio","audio_url":"data:audio/mp4;base64,YWJj"}');
    expect(call().json).toContain('"type":"input_image"');
  });

  it('GPT-6.3 Astra: 途中で切れた応答は失敗として扱う', async () => {
    vi.mocked(httpService.post).mockResolvedValue(reply({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }));
    await expect(run(settingsFor('openai', 'gpt-6.3-astra', ['openai']))).rejects.toThrow('最大出力トークン数');
  });

  it.each([
    ['openai', 'gpt-6.2-sol', /\/v1\/audio\/transcriptions$/, 'gpt-transcribe'],
    ['grok', 'grok-4.7', /\/v1\/stt$/, 'grok-voice-transcribe-2.0'],
  ])('%s: 文字起こしと画像を渡す（file は最後の項目）', async (provider, model, url, sttModel) => {
    vi.mocked(httpService.postFormData).mockResolvedValue(reply({ text: '波の音がする' }));
    vi.mocked(httpService.post).mockResolvedValue(reply({ choices: [{ finish_reason: 'stop', message: { content: STORY } }] }));
    await run(settingsFor(provider, model, [provider]), { image: IMAGE });
    const [sttUrl, form] = vi.mocked(httpService.postFormData).mock.calls[0];
    expect(sttUrl).toMatch(url);
    expect(form.get('model')).toBe(sttModel);
    expect([...form.keys()].pop()).toBe('file');
    expect(call().json).toContain('波の音がする');
    expect(call().json).toContain(IMAGE);
  });

  it('Claude: 選んだ Gemini で文字起こしし、文章と画像を Claude へ渡す', async () => {
    vi.mocked(httpService.post)
      .mockResolvedValueOnce(reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '波の音がする' }] } }] }))
      .mockResolvedValueOnce(reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: STORY }] }));
    await run(settingsFor('claude', 'claude-opus-5-5', ['claude', 'gemini']), { image: IMAGE, transcriber: 'gemini' });
    expect(call(0).url).toContain('gemini');
    expect(call(1).url).toMatch(/\/v1\/messages$/);
    expect(call(1).json).toContain('波の音がする');
    expect(call(1).json).toContain('"media_type":"image/png"');
  });

  it('文字起こし先を選んでいなければ、どこにも送信しない', async () => {
    await expect(run(settingsFor('claude', 'claude-opus-5-5', ['claude', 'openai']))).rejects.toThrow('文字起こしに使うAI');
    expect(httpService.post).not.toHaveBeenCalled();
    expect(httpService.postFormData).not.toHaveBeenCalled();
  });

  it('サブスク枠に画像を渡そうとしたら、文字起こしの前に断る', async () => {
    await expect(run(settingsFor('claude-cli', 'claude-opus-5-5', ['openai']), { image: IMAGE, transcriber: 'openai' })).rejects.toThrow('画像の入力');
    expect(httpService.postFormData).not.toHaveBeenCalled();
  });

  it.each([20000, 60000])('ローカルLLM: 長い文字起こし（%i文字）は縮め、出力形式の指示を残す', async (length) => {
    vi.mocked(httpService.postFormData).mockResolvedValue(reply({ text: 'あ'.repeat(length) }));
    vi.mocked(httpService.post).mockResolvedValue(reply({ choices: [{ finish_reason: 'stop', message: { content: STORY } }] }));
    await run(settingsFor('local', 'local-model', ['openai'], { localContextLength: 5000 }), { transcriber: 'openai' });
    expect(call().json).toContain('audioAnalysis');
    expect(call().json).not.toContain('省略されました');
  });
});
