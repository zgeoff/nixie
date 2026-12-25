import { expect, test } from 'bun:test';
import { parseHomeModels } from './parse-home-models.ts';

function setupTest() {
  return {
    attic: {
      id: 'attic',
      name: 'Attic server',
      api: 'anthropic-messages' as const,
      base_url: 'http://attic.example:11434/v1',
      model: 'moss-7b',
      context_window: 128_000,
      within: '192.0.2.20/32',
      key_path: '/run/secrets/attic-key',
      sees_pictures: true,
    },
  };
}

test('it reads each server of the list, one that sees pictures too', () => {
  const ctx = setupTest();

  expect(parseHomeModels(JSON.stringify([ctx.attic]))).toStrictEqual({
    kind: 'read',
    models: [ctx.attic],
  });
});

test.each([
  [{ id: 'The Attic' }, 'has a wrong id, in entry 1: it is a lowercase word of its own'],
  [{ id: 'constructor' }, 'has a wrong id, in entry 1: it is a lowercase word of its own'],
  [{ api: 'other' }, 'has a wrong api, in entry 1: it is anthropic-messages'],
  [{ context_window: '128k' }, 'has a wrong context_window, in entry 1: it is how many tokens'],
  [{ within: 'attic' }, 'has a wrong within, in entry 1: it is one network'],
  [{ marker_larkspur: 1 }, 'must be a list whose entries hold only id, name'],
])('it refuses an entry with %p, and says what the key holds', (change, issue) => {
  const ctx = setupTest();

  expect(parseHomeModels(JSON.stringify([{ ...ctx.attic, ...change }]))).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringContaining(issue),
  });
});

test('it refuses two servers with one ID', () => {
  const ctx = setupTest();

  expect(parseHomeModels(JSON.stringify([ctx.attic, ctx.attic]))).toStrictEqual({
    kind: 'invalid',
    issue: 'has a wrong id: it is a lowercase word of its own for each server, such as attic',
  });
});

test('it refuses a text that is no list, without repeating it', () => {
  expect(parseHomeModels('marker-larkspur')).toStrictEqual({
    kind: 'invalid',
    issue: 'must be a list of model servers, written as JSON',
  });
});
