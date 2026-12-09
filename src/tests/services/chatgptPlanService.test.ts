import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AIRequest } from '../../types/ai';

// Rust 側の chatgpt_* コマンドを模す。chatgpt_generate は応答ごとに用意した SSE データ行を Channel へ流す
type Reply = { events?: string[]; reject?: string };
const mockState = vi.hoisted(() => ({
  replies: [] as Reply[],
  calls: [] as Array<{ cmd: string; args: Record<string, unknown> }>,
  models: [] as Array<{ slug: string; displayName: string }>,
}));

vi.mock('@tauri-apps/api/core', () => {
  class Channel<T> {
    onmessage: (message: T) => void = () => {};
  }
  const invoke = vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    mockState.calls.push({ cmd, args });
    if (cmd === 'chatgpt_list_models') return mockState.models;
    if (cmd !== 'chatgpt_generate') return undefined;
    const reply = mockState.replies.shift() ?? {};
    if (reply.reject) throw reply.reject;
    const channel = args.onEvent as Channel<string>;
    for (const line of reply.events ?? []) channel.onmessage(line);
    return undefined;
  });
  return { Channel, invoke };
});

import { callChatGptPlan, refreshChatGptPlanModels, CHATGPT_SIGNIN_REQUIRED_MESSAGE } from '../../services/chatgptPlanService';
import { chatgptPlanProvider } from '../../services/providers/chatgptPlan';
import { getSubscriptionCallLog } from '../../services/subscriptionCallLog';

const settings = { provider: 'chatgpt-plan', model: 'gpt-test', temperature: 0.7, maxTokens: 4000 };
const request = (overrides: Partial<AIRequest> = {}): AIRequest => ({ prompt: '本文を書いて', type: 'draft', settings, ...overrides });
const options = { systemPrompt: 'あなたは作家です', maxOutputTokens: 4000 };

const delta = (text: string) => JSON.stringify({ type: 'response.output_text.delta', delta: text });
const completed = JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 120, output_tokens: 40, output_tokens_details: { reasoning_tokens: 10 } } } });
const generateCalls = () => mockState.calls.filter((c) => c.cmd === 'chatgpt_generate').map((c) => c.args.args as Record<string, unknown>);

describe('callChatGptPlan', () => {
  beforeEach(() => {
    mockState.replies = [];
    mockState.calls = [];
  });

  it('delta を連結し、response.completed で成功とする', async () => {
    mockState.replies = [{ events: [delta('むかし'), delta('むかし'), completed] }];
    const chunks: string[] = [];
    const response = await callChatGptPlan(request({ onStream: (c) => chunks.push(c) }), options);

    expect(response.content).toBe('むかしむかし');
    expect(chunks).toEqual(['むかし', 'むかし']);
    expect(response.error).toBeUndefined();
    expect(response.finishReason).toBe('stop');
    expect(response.usage).toEqual({ promptTokens: 120, completionTokens: 40, totalTokens: 160 });
  });

  it('モデル・指示・入力・出力上限を Rust 側へ渡し、temperature は送らない（プラン利用では非対応）', async () => {
    mockState.replies = [{ events: [delta('x'), completed] }];
    await callChatGptPlan(request(), options);
    expect(generateCalls()[0]).toMatchObject({
      model: 'gpt-test', instructions: 'あなたは作家です', input: '本文を書いて', temperature: null, maxOutputTokens: 4000,
    });
  });

  it('終端イベントが無ければ成功扱いにしない', async () => {
    mockState.replies = [{ events: [delta('途中')] }];
    const response = await callChatGptPlan(request(), options);
    expect(response.error).toContain('完了しないまま');
  });

  it('出力上限で打ち切られたら length とする', async () => {
    mockState.replies = [{ events: [delta('途中まで'), JSON.stringify({ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } })] }];
    const response = await callChatGptPlan(request(), options);
    expect(response.finishReason).toBe('length');
    expect(response.content).toBe('途中まで');
  });

  it('ストリーム中の利用枠超過を利用者向けの文言にする', async () => {
    mockState.replies = [{ events: [JSON.stringify({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } } })] }];
    const response = await callChatGptPlan(request(), options);
    expect(response.error).toContain('利用枠の上限');
  });

  it('HTTP エラーのコードを読み分ける（429 上限・403 対象外・ログイン切れ）', async () => {
    mockState.replies = [{ reject: 'http:429:{"error":{"code":"subscription_sharing_usage_limit_exceeded","message":"x"}}' }];
    expect((await callChatGptPlan(request(), options)).error).toContain('利用枠の上限');

    mockState.replies = [{ reject: 'http:403:{"error":{"code":"subscription_sharing_user_not_eligible","message":"x"}}' }];
    expect((await callChatGptPlan(request(), options)).error).toContain('Plus または Pro');

    mockState.replies = [{ reject: 'signin_required' }];
    expect((await callChatGptPlan(request(), options)).error).toBe(CHATGPT_SIGNIN_REQUIRED_MESSAGE);
  });

  it('上限超過では送り直さない（利用枠を無駄に使わない）', async () => {
    mockState.replies = [{ reject: 'http:429:{"error":{"code":"subscription_sharing_usage_limit_exceeded","message":"x"}}' }];
    await callChatGptPlan(request(), options);
    expect(generateCalls()).toHaveLength(1);
  });

  it('max_output_tokens を拒否されたら外して1回だけ送り直し、そのモデルでは以後送らない', async () => {
    const model = 'gpt-no-max';
    const req = request({ settings: { ...settings, model } });
    mockState.replies = [
      { reject: 'http:400:{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: \'max_output_tokens\'"}}' },
      { events: [delta('ok'), completed] },
    ];
    const response = await callChatGptPlan(req, options);
    expect(response.content).toBe('ok');
    expect(generateCalls().map((a) => a.maxOutputTokens)).toEqual([4000, null]);

    mockState.calls = [];
    mockState.replies = [{ events: [delta('again'), completed] }];
    await callChatGptPlan(req, options);
    expect(generateCalls()[0]).toMatchObject({ temperature: null, maxOutputTokens: null });
  });

  it('拒否が届く間に中断されたら、送り直さない', async () => {
    const controller = new AbortController();
    const req = request({ settings: { ...settings, model: 'gpt-abort-during-reject' }, signal: controller.signal });
    mockState.replies = [
      { reject: 'http:400:{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: \'max_output_tokens\'"}}' },
      { events: [delta('should not run'), completed] },
    ];
    const invoke = (await import('@tauri-apps/api/core')).invoke as unknown as { mockImplementationOnce: (fn: (cmd: string, args: Record<string, unknown>) => Promise<unknown>) => void };
    invoke.mockImplementationOnce(async (cmd, args) => {
      mockState.calls.push({ cmd, args });
      controller.abort();
      throw mockState.replies.shift()?.reject;
    });
    const response = await callChatGptPlan(req, options);
    expect(generateCalls()).toHaveLength(1);
    expect(response.content).toBe('');
    expect(response.error).toBeDefined();
  });

  it('モデル未選択・画像入力・中断済みでは呼び出さない', async () => {
    expect((await callChatGptPlan(request({ settings: { ...settings, model: '' } }), options)).error).toContain('モデル');
    expect((await callChatGptPlan(request({ image: 'data:image/png;base64,AAAA' }), options)).error).toContain('画像');
    const controller = new AbortController();
    controller.abort();
    expect((await callChatGptPlan(request({ signal: controller.signal }), options)).error).toBe('生成を中断しました');
    expect(generateCalls()).toHaveLength(0);
  });

  it('呼び出しを計測ログに残す', async () => {
    mockState.replies = [{ events: [delta('x'), completed] }];
    await callChatGptPlan(request({ purpose: 'prose' }), options);
    const log = getSubscriptionCallLog();
    expect(log[log.length - 1]).toMatchObject({ provider: 'chatgpt-plan', purpose: 'prose', inputTokens: 120, outputTokens: 40, thinkingTokens: 10, ok: true });
  });
});

describe('refreshChatGptPlanModels', () => {
  it('取得した一覧でプロバイダーの選択肢を置き換える', async () => {
    mockState.models = [{ slug: 'gpt-a', displayName: 'GPT A' }, { slug: 'gpt-b', displayName: 'GPT B' }];
    await refreshChatGptPlanModels();
    expect(chatgptPlanProvider.models.map((m) => [m.id, m.name])).toEqual([['gpt-a', 'GPT A'], ['gpt-b', 'GPT B']]);
  });
});
