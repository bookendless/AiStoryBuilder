import { describe, it, expect } from 'vitest';
import {
  AI_PROVIDERS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  findModel,
  getMaxOutputTokens,
  getDefaultModelId,
  resolveMaxOutputTokens,
  providerRequiresApiKey,
  isSubscriptionProvider,
  providerAcceptsMediaInput,
  resolveRetiredModel,
} from '../../services/providers';
import { AISettings } from '../../types/ai';

/**
 * AIModel.contextWindow（入力コンテキスト長）を出力上限として API に送っていた不具合の回帰テスト。
 *
 * 設定画面の入力上限・保存値のクランプ・API送信の3経路がすべて
 * getMaxOutputTokens / resolveMaxOutputTokens を通ることを前提にしているため、
 * ここが崩れると「画面は通すのにAPIが400を返す」状態に戻る。
 */

const settingsFor = (provider: string, model: string, maxTokens: number): AISettings => ({
  provider,
  model,
  temperature: 0.7,
  maxTokens,
});

describe('モデル定義の健全性', () => {
  it('全モデルが出力上限をコンテキスト長以下で持っている', () => {
    for (const provider of AI_PROVIDERS) {
      for (const model of provider.models) {
        expect(model.maxOutputTokens, `${provider.id}/${model.id}`).toBeGreaterThan(0);
        expect(model.contextWindow, `${provider.id}/${model.id}`).toBeGreaterThan(0);
        // 出力上限がコンテキスト長を超えるモデルは存在しない。
        // 超えていたら、コンテキスト長を出力上限に取り違えた値が紛れ込んでいる
        expect(model.maxOutputTokens, `${provider.id}/${model.id}`).toBeLessThanOrEqual(model.contextWindow);
      }
    }
  });

  it('出力上限に 1,000,000 以上のコンテキスト長由来の値が紛れ込んでいない', () => {
    for (const provider of AI_PROVIDERS) {
      for (const model of provider.models) {
        expect(model.maxOutputTokens, `${provider.id}/${model.id}`).toBeLessThan(1_000_000);
      }
    }
  });
});

describe('getMaxOutputTokens', () => {
  it('登録済みモデルはモデル定義の値を返す', () => {
    expect(getMaxOutputTokens('gemini', 'gemini-3.8-flash')).toBe(65536);
    expect(getMaxOutputTokens('claude', 'claude-opus-5')).toBe(128000);
    expect(getMaxOutputTokens('claude', 'claude-haiku-4-5-20251001')).toBe(64000);
    expect(getMaxOutputTokens('openai', 'gpt-4o')).toBe(16384);
    expect(getMaxOutputTokens('local', 'local-model')).toBe(8192);
  });

  it('コンテキスト長ではなく出力上限を返す', () => {
    // gemini-3.8-flash は 1M コンテキスト。ここが 1048576 を返すと不具合が再発している
    expect(findModel('gemini', 'gemini-3.8-flash')?.contextWindow).toBe(1048576);
    expect(getMaxOutputTokens('gemini', 'gemini-3.8-flash')).not.toBe(1048576);
  });

  it('未登録のモデルIDは既定値にフォールバックする', () => {
    // 更新で保存済みのモデルIDがリストから消えた場合を想定
    expect(getMaxOutputTokens('claude', 'claude-retired-model')).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(getMaxOutputTokens('unknown-provider', 'whatever')).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(getMaxOutputTokens(undefined, undefined)).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
  });
});

describe('resolveMaxOutputTokens', () => {
  it('sends positive integers and recognizes registered OpenAI dated snapshots', () => {
    expect(resolveMaxOutputTokens(settingsFor('openai', 'gpt-6-sol', 0.5))).toBe(1);
    expect(resolveMaxOutputTokens(settingsFor('openai', 'gpt-6-sol', 4096.9))).toBe(4096);
    expect(getMaxOutputTokens('openai', 'gpt-6-sol-2026-09-27')).toBe(getMaxOutputTokens('openai', 'gpt-6-sol'));
    expect(getMaxOutputTokens('local', 'gpt-6-sol-2026-09-27')).toBe(8192);
    expect(getMaxOutputTokens('openai', 'gpt-6-sol-unregistered')).toBe(8192);
  });
  it('keeps selection defaults independent of display order', () => {
    for (const provider of AI_PROVIDERS) {
      // ChatGPT プランはログイン後に /v1/models から一覧を取得するため、固定の既定モデルを持たない
      if (provider.subscription === 'chatgpt') continue;
      const expected = getDefaultModelId(provider.id);
      expect(provider.models.some(m => m.id === expected)).toBe(true);
      const original = provider.models;
      try { provider.models = [...original].reverse(); expect(getDefaultModelId(provider.id)).toBe(expected); }
      finally { provider.models = original; }
    }
  });
  it('設定値が上限以下ならそのまま使う', () => {
    expect(resolveMaxOutputTokens(settingsFor('claude', 'claude-opus-5', 3000))).toBe(3000);
  });

  it('設定値が上限を超えたら上限で頭打ちにする', () => {
    expect(resolveMaxOutputTokens(settingsFor('claude', 'claude-opus-5', 1000000))).toBe(128000);
    expect(resolveMaxOutputTokens(settingsFor('gemini', 'gemini-3.8-flash', 2000000))).toBe(65536);
  });

  it('ローカルLLMは 8,192 で頭打ちになる（従来の送信時クランプと同値）', () => {
    expect(resolveMaxOutputTokens(settingsFor('local', 'local-model', 32768))).toBe(8192);
    expect(resolveMaxOutputTokens(settingsFor('local', 'local-model', 4000))).toBe(4000);
  });

  it('未登録モデルは既定値で頭打ちにする', () => {
    expect(resolveMaxOutputTokens(settingsFor('local', 'm', 100))).toBe(100);
    expect(resolveMaxOutputTokens(settingsFor('local', 'm', 999999))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
  });

  it('NaN や 0 以下は送らず既定値にフォールバックする', () => {
    // 数値入力を空にすると parseInt が NaN を返す。そのまま送ると原因の分かりにくい400になる
    expect(resolveMaxOutputTokens(settingsFor('claude', 'claude-opus-5', NaN))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveMaxOutputTokens(settingsFor('claude', 'claude-opus-5', 0))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveMaxOutputTokens(settingsFor('claude', 'claude-opus-5', -1))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    // フォールバック値もモデルの上限を超えない
    expect(resolveMaxOutputTokens(settingsFor('local', 'local-model', NaN))).toBe(8192);
  });
});

describe('resolveRetiredModel', () => {
  const now = Date.parse('2026-12-31T00:00:00Z');
  it('終了済み・転送中のモデルは、一覧にある後継へ読み替える', () => {
    for (const [provider, model, successor] of [
      ['claude', 'claude-sonnet-4-5-20250929', 'claude-sonnet-5-6'],
      ['openai', 'o3', 'gpt-6.2-sol'],
      ['openai', 'o3-mini', 'gpt-5.6-sol'],
      ['openai', 'o4-mini', 'gpt-5.6-terra'],
      ['gemini', 'gemini-3.7-flash', 'gemini-3.8-flash'],
      ['gemini', 'gemini-3.5-flash', 'gemini-3.6-flash'],
      ['gemini', 'gemini-2.5-pro', 'gemini-3.8-flash'],
      ['gemini', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'],
    ]) {
      expect(resolveRetiredModel(provider, model, now)).toBe(successor);
      expect(findModel(provider, successor)).toBeDefined();
      expect(findModel(provider, model)).toBeUndefined();
    }
  });
  it('終了予定のモデルは、終了日までは読み替えない', () => {
    for (const [provider, model, date, successor] of [
      ['claude', 'claude-opus-4-5-20251101', '2027-01-22', 'claude-opus-5-6'],
      ['openai', 'gpt-4o', '2027-01-14', 'gpt-6-luna'],
      ['openai', 'gpt-4o-mini', '2027-01-14', 'gpt-6-luna'],
      ['openai', 'gpt-5.4-nano', '2027-04-01', 'gpt-6-luna'],
    ]) {
      expect(resolveRetiredModel(provider, model, Date.parse(date) - 1)).toBe(model);
      expect(resolveRetiredModel(provider, model, Date.parse(date))).toBe(successor);
      expect(findModel(provider, successor)).toBeDefined();
    }
  });
  it('使えるモデルや、ほかのプロバイダーの同名モデルには触れない', () => {
    expect(resolveRetiredModel('claude', 'claude-opus-5-5', now)).toBe('claude-opus-5-5');
    expect(resolveRetiredModel('local', 'o3', now)).toBe('o3');
  });
});

describe('プロバイダーの性質の判定', () => {
  it('サブスク枠は APIキー不要・画像音声の入力不可', () => {
    for (const id of ['claude-cli', 'chatgpt-plan', 'gemini-cli']) {
      expect(isSubscriptionProvider(id)).toBe(true);
      expect(providerRequiresApiKey(id)).toBe(false);
      expect(providerAcceptsMediaInput(id)).toBe(false);
    }
  });

  it('APIキーのプロバイダーとローカルLLMは画像音声の入力を受け付ける', () => {
    for (const id of ['openai', 'claude', 'gemini', 'grok', 'local']) {
      expect(isSubscriptionProvider(id)).toBe(false);
      expect(providerAcceptsMediaInput(id)).toBe(true);
    }
    expect(providerRequiresApiKey('local')).toBe(false);
    expect(providerRequiresApiKey('openai')).toBe(true);
  });

  it('未登録の ID は安全側（APIキーが必要）に倒す', () => {
    expect(providerRequiresApiKey('unknown')).toBe(true);
    expect(isSubscriptionProvider(undefined)).toBe(false);
  });
});
