import { expect, test } from 'bun:test';
import { compactionConfigSchema } from './compaction-config-schema';

test('it compacts at 0.8 of the window with a heads-up at 0.7, a summary cap of 2,000 tokens and a tool result cap of 50,000 tokens and a recent tail of 20,000 tokens when the file sets none', () => {
  expect(compactionConfigSchema.parse({})).toStrictEqual({
    threshold: 0.8,
    headsUp: 0.7,
    summaryTokens: 2000,
    toolResultTokens: 50_000,
    recentTokens: 20_000,
  });
});

test('it reads the tool result cap the file sets', () => {
  const result = compactionConfigSchema.safeParse({ tool_result_tokens: 20_000 });

  expect(result.data).toStrictEqual({
    threshold: 0.8,
    headsUp: 0.7,
    summaryTokens: 2000,
    toolResultTokens: 20_000,
    recentTokens: 20_000,
  });
});

test('it reads the recent tail the file sets, and lets it be zero', () => {
  const result = compactionConfigSchema.safeParse({ recent_tokens: 0 });

  expect(result.data).toStrictEqual({
    threshold: 0.8,
    headsUp: 0.7,
    summaryTokens: 2000,
    toolResultTokens: 50_000,
    recentTokens: 0,
  });
});

test('it refuses a tool result cap of zero', () => {
  const result = compactionConfigSchema.safeParse({ tool_result_tokens: 0 });

  expect(result.error?.issues).toPartiallyContain({ path: ['tool_result_tokens'] });
});

test('it reads the threshold, the heads-up and the summary cap the file sets', () => {
  const result = compactionConfigSchema.safeParse({
    threshold: 0.6,
    heads_up: 0.5,
    summary_tokens: 3000,
  });

  expect(result.data).toStrictEqual({
    threshold: 0.6,
    headsUp: 0.5,
    summaryTokens: 3000,
    toolResultTokens: 50_000,
    recentTokens: 20_000,
  });
});

test('it keeps the default heads-up under a threshold the file lowers to 0.6', () => {
  const result = compactionConfigSchema.safeParse({ threshold: 0.6, summary_tokens: 3000 });

  expect(result.data).toStrictEqual({
    threshold: 0.6,
    headsUp: 0.525,
    summaryTokens: 3000,
    toolResultTokens: 50_000,
    recentTokens: 20_000,
  });
});

test('it refuses a heads-up at the threshold', () => {
  const result = compactionConfigSchema.safeParse({
    threshold: 0.8,
    heads_up: 0.8,
    summary_tokens: 2000,
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['heads_up'] });
});

test('it refuses a heads-up of zero', () => {
  const result = compactionConfigSchema.safeParse({
    threshold: 0.8,
    heads_up: 0,
    summary_tokens: 2000,
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['heads_up'] });
});

test('it refuses a threshold past the whole window', () => {
  const result = compactionConfigSchema.safeParse({ threshold: 1.2, summary_tokens: 2000 });

  expect(result.error?.issues).toPartiallyContain({ path: ['threshold'] });
});

test('it refuses a threshold of zero', () => {
  const result = compactionConfigSchema.safeParse({ threshold: 0, summary_tokens: 2000 });

  expect(result.error?.issues).toPartiallyContain({ path: ['threshold'] });
});

test('it refuses a summary cap under 100 tokens', () => {
  const result = compactionConfigSchema.safeParse({ threshold: 0.8, summary_tokens: 50 });

  expect(result.error?.issues).toPartiallyContain({ path: ['summary_tokens'] });
});

test('it refuses an unknown key', () => {
  const result = compactionConfigSchema.safeParse({ threshold: 0.8, summary_words: 1500 });

  expect(result.error?.issues).toPartiallyContain({ code: 'unrecognized_keys' });
});
