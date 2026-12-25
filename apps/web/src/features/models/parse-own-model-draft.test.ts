import { expect, test } from 'bun:test';
import { parseOwnModelDraft } from './parse-own-model-draft.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { toOwnModelDraft } from './to-own-model-draft.ts';
import type { OwnModelDraft } from './types.ts';

function setupTest() {
  const draft = { ...toOwnModelDraft(null), contextWindow: '256000' };

  return { parse: (fields: Partial<OwnModelDraft>) => parseOwnModelDraft({ ...draft, ...fields }) };
}

test('it loses nothing that the list knows when you save a listed model unchanged', () => {
  const known = {
    contextWindow: 400_000,
    efforts: ['medium' as const, 'low' as const, 'high' as const],
    prices: {
      input: 2,
      output: 10,
      cachedInput: 0.2,
      cacheWrite: 2.5,
      cacheWrite1h: 4,
      longPrompt: {
        input: 4,
        output: 15,
        cachedInput: 0.4,
        cacheWrite: 5,
        cacheWrite1h: 8,
        overTokens: 200_000,
      },
    },
    pictures: { count: 20, bytes: 10_485_761 },
    canLoadTools: true,
  };

  const saved = parseOwnModelDraft(toOwnModelDraft(buildMockModel(known)));

  expect(saved).toStrictEqual({ model: known });
});

test('it leaves out what you left empty', () => {
  const ctx = setupTest();

  expect(ctx.parse({})).toStrictEqual({
    model: { contextWindow: 256_000, efforts: ['medium'], canLoadTools: false },
  });
});

test.each([
  { title: 'no window', fields: { contextWindow: '' }, issue: /context window/u },
  { title: 'a window in words', fields: { contextWindow: '256k' }, issue: /context window/u },
  { title: 'no effort', fields: { efforts: [] }, issue: /effort/u },
  {
    title: 'an input price alone',
    fields: {
      rates: { input: '2', output: '', cachedInput: '', cacheWrite: '', cacheWrite1h: '' },
    },
    issue: /output/u,
  },
  {
    title: 'a price below nothing',
    fields: {
      rates: { input: '-1', output: '10', cachedInput: '', cacheWrite: '', cacheWrite1h: '' },
    },
    issue: /input/u,
  },
  {
    title: 'a cache price that is no number',
    fields: {
      rates: { input: '2', output: '10', cachedInput: 'free', cacheWrite: '', cacheWrite1h: '' },
    },
    issue: /number/u,
  },
  {
    title: 'a long price with no start',
    fields: {
      rates: { input: '2', output: '10', cachedInput: '', cacheWrite: '', cacheWrite1h: '' },
      longRates: { input: '2', output: '10', cachedInput: '', cacheWrite: '', cacheWrite1h: '' },
    },
    issue: /long/u,
  },
  {
    title: 'a long price alone',
    fields: {
      longRates: { input: '2', output: '10', cachedInput: '', cacheWrite: '', cacheWrite1h: '' },
      overTokens: '200000',
    },
    issue: /long/u,
  },
  {
    title: 'more pictures than nixie holds',
    fields: { pictures: 'some' as const, pictureCount: '5', pictureMebibytes: '25' },
    issue: /24 MiB/u,
  },
])('it asks you to put $title right', (row) => {
  const ctx = setupTest();

  expect(ctx.parse(row.fields)).toStrictEqual({
    issue: expect.stringMatching(row.issue),
  });
});
