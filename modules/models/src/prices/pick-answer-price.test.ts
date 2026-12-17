import { expect, test } from 'bun:test';
import { buildTestModelsOptions } from '../test-utils/build-test-models-options.ts';
import { pickAnswerPrice } from './pick-answer-price.ts';

function setupTest() {
  const profile = {
    api: 'orchard-messages',
    baseURL: 'https://models.orchard.test/v1',
    model: 'orchard-large',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  } as const;

  const stored = {
    kind: 'set',
    from: 'stored',
    profileID: 'daily',
    profile,
    contextWindow: 200_000,
    issue: null,
  } as const;

  return {
    makePricer: buildTestModelsOptions(null).makePricer,
    effectives: {
      priced: { ...stored, prices: { input: 3, output: 15 }, changedAtMs: null },
      changedBefore: { ...stored, prices: { input: 3, output: 15 }, changedAtMs: 999 },
      changedAtStart: { ...stored, prices: { input: 3, output: 15 }, changedAtMs: 1000 },
      changedDuring: { ...stored, prices: { input: 3, output: 15 }, changedAtMs: 1001 },
      unpriced: { ...stored, prices: null, changedAtMs: null },
      fallback: {
        ...stored,
        from: 'fallback',
        profileID: null,
        prices: null,
        changedAtMs: null,
        issue: 'damaged',
      },
      none: { kind: 'none' },
      invalid: { kind: 'invalid', issue: 'unreadable' },
    } as const,
  };
}

test.each([
  {
    name: 'a request after its role or profile last changed',
    effective: 'changedBefore',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: 4.5,
  },
  {
    name: 'settings that never changed',
    effective: 'priced',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: 4.5,
  },
  {
    name: 'a request during which its role or profile changed',
    effective: 'changedDuring',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a change in the millisecond the request started',
    effective: 'changedAtStart',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a profile with no prices',
    effective: 'unpriced',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a role on its fallback after damage',
    effective: 'fallback',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'no profile',
    effective: 'none',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a broken profile',
    effective: 'invalid',
    model: 'orchard-large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'an answer from another model',
    effective: 'priced',
    model: 'orchard-small',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a model whose name only starts the same',
    effective: 'priced',
    model: 'orchard-large-2',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'a model in other letter case',
    effective: 'priced',
    model: 'Orchard-Large',
    api: 'orchard-messages',
    expected: null,
  },
  {
    name: 'the same model through another api name',
    effective: 'priced',
    model: 'orchard-large',
    api: 'orchard-plan',
    expected: 4.5,
  },
] as const)('it prices $name', (row) => {
  const ctx = setupTest();

  const price = pickAnswerPrice({
    effective: ctx.effectives[row.effective],
    makePricer: ctx.makePricer,
    usage: {
      inputTokens: 1_000_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 100_000,
    },
    source: { provider: 'orchard', api: row.api, model: row.model },
    startedAtMs: 1000,
  });

  expect(price).toBe(row.expected);
});
