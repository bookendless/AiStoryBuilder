import { describe, it, expect } from 'vitest';
import { getModelPrice, estimateCost, formatUsd } from '../../utils/aiPricingUtils';

describe('getModelPrice', () => {
  it('サブスク枠は従量課金されないため 0 円として扱う（OpenAI の単価で架空の料金を出さない）', () => {
    expect(getModelPrice('claude-cli', 'claude-sonnet-5')).toEqual({ input: 0, output: 0 });
    expect(getModelPrice('chatgpt-plan', 'gpt-5.6-sol')).toEqual({ input: 0, output: 0 });
  });
  it('Claude Opusは高単価', () => {
    expect(getModelPrice('claude', 'claude-opus-4-8')).toEqual({ input: 5, output: 25 });
  });
  it('Claude Fable 5はOpusより高単価', () => {
    expect(getModelPrice('claude', 'claude-fable-5')).toEqual({ input: 10, output: 50 });
  });
  it('Claude Opus 5.5 / Sonnet 5 は旧世代より安い専用行を使う', () => {
    expect(getModelPrice('claude', 'claude-opus-5-5')).toEqual({ input: 4, output: 20 });
    expect(getModelPrice('claude', 'claude-sonnet-5')).toEqual({ input: 2, output: 10 });
    // 旧世代は汎用行のまま
    expect(getModelPrice('claude', 'claude-opus-5')).toEqual({ input: 5, output: 25 });
    expect(getModelPrice('claude', 'claude-sonnet-4-6')).toEqual({ input: 3, output: 15 });
  });
  it('GPT-6系は公式の実額を使う', () => {
    expect(getModelPrice('openai', 'gpt-6-astra')).toEqual({ input: 10, output: 50 });
    expect(getModelPrice('openai', 'gpt-6-sol')).toEqual({ input: 2, output: 10 });
    expect(getModelPrice('openai', 'gpt-6-luna')).toEqual({ input: 0.1, output: 0.5 });
  });
  it('Grok 4.7 は 4.6 と同じ単価', () => {
    expect(getModelPrice('grok', 'grok-4.7')).toEqual({ input: 2, output: 6 });
  });
  it('Claude Haikuは低単価', () => {
    expect(getModelPrice('claude', 'claude-haiku-4-5-20251001')).toEqual({ input: 1, output: 5 });
  });
  it('gpt-5.4-nano は専用行の実額を使う（汎用nano行に落ちない）', () => {
    expect(getModelPrice('openai', 'gpt-5.4-nano')).toEqual({ input: 0.2, output: 1.25 });
  });
  it('gpt-5.4-mini は専用行の実額を使う（汎用mini行に落ちない）', () => {
    expect(getModelPrice('openai', 'gpt-5.4-mini')).toEqual({ input: 0.75, output: 4.5 });
  });
  it('専用行のない mini / nano は汎用行にフォールバックする', () => {
    expect(getModelPrice('openai', 'gpt-5.6-nano')).toEqual({ input: 0.05, output: 0.4 });
    expect(getModelPrice('openai', 'gpt-5.6-mini')).toEqual({ input: 0.25, output: 2 });
  });
  it('Geminiのflash-liteはflashより先にマッチ', () => {
    expect(getModelPrice('gemini', 'gemini-3.1-flash-lite')).toEqual({ input: 0.25, output: 1.5 });
    expect(getModelPrice('gemini', 'gemini-2.5-flash-lite')).toEqual({ input: 0.1, output: 0.4 });
    expect(getModelPrice('gemini', 'gemini-2.5-flash')).toEqual({ input: 0.3, output: 2.5 });
  });
  it('2026年12月時点の新モデルは公式の単価', () => {
    expect(getModelPrice('gemini', 'gemini-4-carbon')).toEqual({ input: 4, output: 20 });
    expect(getModelPrice('gemini', 'gemini-4-neon')).toEqual({ input: 3, output: 15 });
    expect(getModelPrice('gemini', 'gemini-4-hydrogen')).toEqual({ input: 1.5, output: 7.5 });
    expect(getModelPrice('gemini', 'gemini-3.8-flash')).toEqual({ input: 1.5, output: 7.5 });
    expect(getModelPrice('gemini', 'gemini-helium')).toEqual({ input: 1.5, output: 7.5 });
    expect(getModelPrice('claude', 'claude-opus-5-6')).toEqual({ input: 4, output: 20 });
    expect(getModelPrice('claude', 'claude-sonnet-5-6')).toEqual({ input: 2, output: 10 });
    expect(getModelPrice('openai', 'gpt-6.2-astra')).toEqual({ input: 8, output: 40 });
    expect(getModelPrice('openai', 'gpt-6.2-sol')).toEqual({ input: 2, output: 10 });
    expect(getModelPrice('openai', 'gpt-6.1-terra')).toEqual({ input: 1, output: 5 });
    expect(getModelPrice('openai', 'gpt-6-astra')).toEqual({ input: 10, output: 50 });
    expect(getModelPrice('claude', 'claude-fable-5-2')).toEqual({ input: 8, output: 40 });
    expect(getModelPrice('claude', 'claude-fable-5-1')).toEqual({ input: 10, output: 50 });
    expect(getModelPrice('claude', 'claude-sonnet-5-5')).toEqual({ input: 2, output: 10 });
    expect(getModelPrice('claude', 'claude-haiku-5-5')).toEqual({ input: 0.1, output: 0.5 });
    expect(getModelPrice('claude', 'claude-haiku-4-5-20251001')).toEqual({ input: 1, output: 5 });
  });
  it('ローカルは無料', () => {
    expect(getModelPrice('local', 'local-model')).toEqual({ input: 0, output: 0 });
  });
  it('モデルIDの大文字表記も同じ単価にマッチする', () => {
    expect(getModelPrice('claude', 'Claude-3-OPUS')).toEqual({ input: 5, output: 25 });
  });
  it('未知プロバイダーはOpenAI既定単価にフォールバックする', () => {
    expect(getModelPrice('unknown', 'whatever')).toEqual({ input: 1, output: 8 });
  });
});

describe('estimateCost', () => {
  it('入出力トークンから概算コストを計算する', () => {
    // opus: input 5/1M, output 25/1M
    // 1M input + 1M output = 5 + 25 = 30
    expect(estimateCost('claude', 'claude-opus-4-8', 1_000_000, 1_000_000)).toBeCloseTo(30);
  });
  it('ローカルは常に0', () => {
    expect(estimateCost('local', 'local-model', 1_000_000, 1_000_000)).toBe(0);
  });
});

describe('formatUsd', () => {
  it('0は$0.00', () => {
    expect(formatUsd(0)).toBe('$0.00');
  });
  it('極小額は < $0.001', () => {
    expect(formatUsd(0.0005)).toBe('< $0.001');
  });
  it('1未満は小数3桁', () => {
    expect(formatUsd(0.123)).toBe('$0.123');
  });
  it('1以上は小数2桁', () => {
    expect(formatUsd(12.345)).toBe('$12.35');
  });
});
