import { afterEach, describe, expect, it, vi } from 'vitest';
import { retryApiCall, isRetryableAIError } from '../../utils/apiUtils';
import { APIError } from '../../types/errors';
afterEach(() => vi.useRealTimers());
it.each(['success', 'failure'])('clears the timeout after %s', async mode => {
  vi.useFakeTimers();
  const result = retryApiCall(() => mode === 'success' ? Promise.resolve('ok') : Promise.reject(new Error('failed')), { retryConfig: { maxRetries: 0, baseDelay: 1, maxDelay: 1, backoffMultiplier: 1 } });
  if (mode === 'success') expect(await result).toBe('ok'); else await expect(result).rejects.toThrow('failed');
  expect(vi.getTimerCount()).toBe(0);
});
it('can delegate timeout ownership to an abortable transport', async () => {
  vi.useFakeTimers();
  let finish!: (text: string) => void;
  const result = retryApiCall(() => new Promise<string>(resolve => { finish = resolve; }), { timeout: 0 });
  await vi.advanceTimersByTimeAsync(30001); expect(vi.getTimerCount()).toBe(0);
  finish('partial retained'); expect(await result).toBe('partial retained');
});

describe('isRetryableAIError', () => {
  it('分類で判定し、レート制限・サーバー・通信の失敗だけを再試行する', () => {
    expect(isRetryableAIError(new APIError('Claude API エラー: 混雑しています', 'rate_limit', 'CLAUDE_429'))).toBe(true);
    expect(isRetryableAIError(new APIError('Gemini API エラー: 内部エラー', 'server_error', 'GEMINI_503'))).toBe(true);
    expect(isRetryableAIError(new APIError('ネットワークエラー: Failed to fetch', 'network'))).toBe(true);
    expect(isRetryableAIError(new APIError('タイムアウトエラー', 'timeout', 'TIMEOUT'))).toBe(false);
    expect(isRetryableAIError(new APIError('APIキーが無効です', 'api_key_invalid', 'CLAUDE_401'))).toBe(false);
    expect(isRetryableAIError(new DOMException('中断しました', 'AbortError'))).toBe(false);
    expect(isRetryableAIError('rate limit')).toBe(false);
  });
});

describe('retryApiCall と中断', () => {
  const config = { maxRetries: 3, baseDelay: 1000, maxDelay: 1000, backoffMultiplier: 1 };

  it('再試行の待機中に中断されたら、次の呼び出しをせずに失敗を返す', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const call = vi.fn(() => Promise.reject(new APIError('混雑', 'rate_limit')));
    const result = retryApiCall(call, { timeout: 0, signal: controller.signal, retryConfig: config, shouldRetry: isRetryableAIError });
    const assertion = expect(result).rejects.toThrow('混雑');
    await vi.advanceTimersByTimeAsync(10);
    expect(call).toHaveBeenCalledTimes(1);
    controller.abort();
    await assertion;
    await vi.advanceTimersByTimeAsync(5000);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('中断済みなら最初の失敗で止める', async () => {
    const controller = new AbortController();
    controller.abort();
    const call = vi.fn(() => Promise.reject(new APIError('混雑', 'rate_limit')));
    await expect(retryApiCall(call, { timeout: 0, signal: controller.signal, retryConfig: config })).rejects.toThrow('混雑');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('再試行できる失敗は上限まで繰り返す', async () => {
    vi.useFakeTimers();
    const call = vi.fn()
      .mockRejectedValueOnce(new APIError('混雑', 'rate_limit'))
      .mockResolvedValueOnce('ok');
    const result = retryApiCall(call, { timeout: 0, retryConfig: config, shouldRetry: isRetryableAIError });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('ok');
    expect(call).toHaveBeenCalledTimes(2);
  });
});
