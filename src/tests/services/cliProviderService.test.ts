import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AIRequest } from '../../types/ai';

// Rust 側の cli_generate を模す。invoke に渡された Channel へ stream-json の行を流してから戻る
const mockState = vi.hoisted(() => ({
  lines: [] as string[],
  exit: { exitCode: 0, stderr: '' } as { exitCode: number | null; stderr: string },
  reject: undefined as string | undefined,
  calls: [] as Array<{ cmd: string; args: Record<string, unknown> }>,
}));

vi.mock('@tauri-apps/api/core', () => {
  class Channel<T> {
    onmessage: (message: T) => void = () => {};
  }
  const invoke = vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    mockState.calls.push({ cmd, args });
    if (cmd !== 'cli_generate') return undefined;
    if (mockState.reject) throw mockState.reject;
    const channel = args.onEvent as Channel<string>;
    for (const line of mockState.lines) channel.onmessage(line);
    return mockState.exit;
  });
  return { Channel, invoke };
});

import { callClaudeCli, callGeminiCli, parseAgyModels, describeAgyError } from '../../services/cliProviderService';
import { getSubscriptionCallLog } from '../../services/subscriptionCallLog';

const settings = { provider: 'claude-cli', model: 'claude-sonnet-5', temperature: 0.7, maxTokens: 4000 };
const baseRequest = (overrides: Partial<AIRequest> = {}): AIRequest => ({
  prompt: '本文を書いて', type: 'draft', settings, ...overrides,
});
const options = { systemPrompt: 'あなたは作家です', maxOutputTokens: 4000 };

const delta = (text: string) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
const result = (extra: Record<string, unknown> = {}) => JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, result: '', stop_reason: 'end_turn',
  // 実際の CLI はキャッシュ分を input_tokens に含めず別の項目で返す（合計 2200）
  usage: { input_tokens: 200, cache_creation_input_tokens: 1500, cache_read_input_tokens: 500, output_tokens: 300, output_tokens_details: { thinking_tokens: 100 } },
  total_cost_usd: 0.01, ...extra,
});
const rateLimit = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.08 }, seven_day: { utilization: 0.32 } } } });

describe('callClaudeCli', () => {
  beforeEach(() => {
    mockState.lines = [];
    mockState.exit = { exitCode: 0, stderr: '' };
    mockState.reject = undefined;
    mockState.calls = [];
  });

  it('text_delta を連結して本文にし、ストリームにも流す', async () => {
    mockState.lines = [rateLimit, delta('むかし'), delta('むかし'), result()];
    const chunks: string[] = [];
    const response = await callClaudeCli(baseRequest({ onStream: (c) => chunks.push(c) }), options);

    expect(response.content).toBe('むかしむかし');
    expect(chunks).toEqual(['むかし', 'むかし']);
    expect(response.error).toBeUndefined();
    expect(response.finishReason).toBe('stop');
    expect(response.usage).toEqual({ promptTokens: 2200, completionTokens: 300, totalTokens: 2500 });
  });

  it('システムプロンプト・モデル・出力上限を Rust 側へ渡す', async () => {
    mockState.lines = [delta('x'), result()];
    await callClaudeCli(baseRequest(), options);

    const args = mockState.calls[0].args.args as Record<string, unknown>;
    expect(args).toMatchObject({ cli: 'claude', model: 'claude-sonnet-5', systemPrompt: 'あなたは作家です', prompt: '本文を書いて', maxOutputTokens: 4000 });
    expect(args.requestId).toMatch(/^[0-9a-f-]+$/);
  });

  it('部分メッセージが無いときは確定メッセージの text ブロックを使う', async () => {
    mockState.lines = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: '確定本文' }] } }),
      result(),
    ];
    const response = await callClaudeCli(baseRequest(), options);
    expect(response.content).toBe('確定本文');
  });

  it('result が is_error ならその文言をエラーにする（ログイン切れ・利用上限など）', async () => {
    mockState.lines = [result({ is_error: true, subtype: 'error', result: 'Not logged in' })];
    const response = await callClaudeCli(baseRequest(), options);
    expect(response.error).toContain('Not logged in');
  });

  it('result 行が来なければ stderr を添えて失敗にする', async () => {
    mockState.exit = { exitCode: 1, stderr: 'unknown option' };
    const response = await callClaudeCli(baseRequest(), options);
    expect(response.error).toContain('終了コード 1');
    expect(response.error).toContain('unknown option');
  });

  it('上限到達は length として扱う', async () => {
    mockState.lines = [delta('途中まで'), result({ stop_reason: 'max_tokens' })];
    const response = await callClaudeCli(baseRequest(), options);
    expect(response.finishReason).toBe('length');
    expect(response.content).toBe('途中まで');
  });

  it('Rust 側の中断・タイムアウトを利用者向けの文言にする', async () => {
    mockState.reject = 'timeout';
    const response = await callClaudeCli(baseRequest({ timeout: 60000 }), options);
    expect(response.error).toContain('60秒');

    mockState.reject = 'cancelled';
    expect((await callClaudeCli(baseRequest(), options)).error).toBe('生成を中断しました');
  });

  it('中断済みのシグナルでは CLI を起動しない', async () => {
    const controller = new AbortController();
    controller.abort();
    const response = await callClaudeCli(baseRequest({ signal: controller.signal }), options);
    expect(response.error).toBe('生成を中断しました');
    expect(mockState.calls).toHaveLength(0);
  });

  it('画像入力は CLI に渡さず断る', async () => {
    const response = await callClaudeCli(baseRequest({ image: 'data:image/png;base64,AAAA' }), options);
    expect(response.error).toContain('画像');
    expect(mockState.calls).toHaveLength(0);
  });

  it('呼び出しごとに消費量（トークン・枠の消費率）を記録する', async () => {
    mockState.lines = [rateLimit, delta('x'), result()];
    await callClaudeCli(baseRequest({ purpose: 'prose' }), options);

    const log = getSubscriptionCallLog();
    const last = log[log.length - 1];
    expect(last).toMatchObject({
      purpose: 'prose', inputTokens: 2200, outputTokens: 300, thinkingTokens: 100,
      costUsd: 0.01, fiveHourUtilization: 0.08, sevenDayUtilization: 0.32, ok: true,
    });
  });
});

describe('callGeminiCli（Antigravity CLI）', () => {
  const geminiSettings = { provider: 'gemini-cli', model: 'auto', temperature: 0.7, maxTokens: 4000 };
  const request = (overrides: Partial<AIRequest> = {}): AIRequest => ({
    prompt: '本文を書いて', type: 'draft', settings: geminiSettings, ...overrides,
  });
  const step = (text_delta: string, step_type = 'agent_response') =>
    JSON.stringify({ type: 'step_update', step_update: { step_index: 1, state: 'ACTIVE', step_type, text_delta } });
  // 公式の Headless mode の例と同じ {"event":"result","result":{...}} の形
  const agyResult = (extra: Record<string, unknown> = {}) => JSON.stringify({
    event: 'result',
    result: { status: 'SUCCESS', response: 'こんにちは。世界', usage: { input_tokens: 1200, output_tokens: 80, thinking_tokens: 20 }, ...extra },
  });

  beforeEach(() => {
    mockState.lines = [];
    mockState.exit = { exitCode: 0, stderr: '' };
    mockState.reject = undefined;
    mockState.calls = [];
  });

  it('agy を指定して起動し、本文を流しながら確定した本文を返す', async () => {
    mockState.lines = [
      JSON.stringify({ event: 'init', conversation_id: 'c1', init: { cwd: '/tmp' } }),
      step('こんにちは。'),
      step('{"path":"x"}', 'tool'),
      step('世界'),
      agyResult(),
    ];
    const chunks: string[] = [];
    const res = await callGeminiCli(request({ onStream: (t) => chunks.push(t) }), { systemPrompt: 'あなたは作家です' });

    expect(res.error).toBeUndefined();
    expect(res.content).toBe('こんにちは。世界');
    expect(chunks).toEqual(['こんにちは。', '世界']);
    expect(res.finishReason).toBe('stop');
    expect(res.usage).toEqual({ promptTokens: 1200, completionTokens: 80, totalTokens: 1280 });
    const args = mockState.calls[0].args.args as Record<string, unknown>;
    expect(args.cli).toBe('agy');
    expect(args.model).toBe('auto');
    expect(args.systemPrompt).toBe('あなたは作家です');
  });

  it('平らな形のイベントも読む', async () => {
    mockState.lines = [
      JSON.stringify({ type: 'step_update', step_type: 'agent_response', text_delta: '本文' }),
      JSON.stringify({ type: 'result', status: 'SUCCESS', response: '' }),
    ];
    const res = await callGeminiCli(request(), { systemPrompt: '' });
    expect(res.error).toBeUndefined();
    expect(res.content).toBe('本文');
  });

  it('失敗した result はログインや利用枠の案内に言い換える', async () => {
    mockState.lines = [agyResult({ status: 'ERROR', response: '', error: { type: 'auth', message: 'authentication required' } })];
    const res = await callGeminiCli(request(), { systemPrompt: '' });
    expect(res.error).toContain('ログインしていません');
  });

  it('result が無ければ stderr から理由を伝える', async () => {
    mockState.exit = { exitCode: 1, stderr: 'RESOURCE_EXHAUSTED: quota exceeded' };
    const res = await callGeminiCli(request(), { systemPrompt: '' });
    expect(res.error).toContain('利用枠の上限');
  });

  it('画像・音声の入力は CLI を起動せずに断る', async () => {
    const res = await callGeminiCli(request({ image: 'data:image/png;base64,xx' } as Partial<AIRequest>), { systemPrompt: '' });
    expect(res.error).toContain('画像・音声');
    expect(mockState.calls).toHaveLength(0);
  });
});

describe('parseAgyModels', () => {
  it('JSON の配列を読む', () => {
    expect(parseAgyModels(JSON.stringify([{ slug: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash' }, 'gemini-3.1-pro']))).toEqual([
      { slug: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash' },
      { slug: 'gemini-3.1-pro', displayName: 'gemini-3.1-pro' },
    ]);
  });

  it('表形式の出力から見出しを除いて読む', () => {
    const out = 'Available models:\n  * gemini-3.8-flash   Gemini 3.8 Flash (default)\n  - claude-sonnet-5 - Claude Sonnet 5\n\nNAME  DESCRIPTION\n';
    expect(parseAgyModels(out).map((m) => m.slug)).toEqual(['gemini-3.8-flash', 'claude-sonnet-5']);
    expect(parseAgyModels(out)[1].displayName).toBe('Claude Sonnet 5');
  });

  it('オプションのように読める名前は拾わない', () => {
    expect(parseAgyModels('--dangerously-skip-permissions\n12345')).toEqual([]);
  });
});

describe('describeAgyError', () => {
  it('分類できない失敗はそのまま伝える', () => {
    expect(describeAgyError('unknown model: x')).toBe('Antigravity CLI エラー: unknown model: x');
  });
});
