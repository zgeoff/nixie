import { expect, test } from 'bun:test';
import { findBodyRefusal } from './find-body-refusal.ts';

function setupTest() {
  const encoder = new TextEncoder();

  return {
    // Asks for garden/moss-mini, pinned to one upstream when the test names it.
    readRefusal: (upstream: string | null, body: string) => {
      const pinned = upstream === null ? {} : { upstream };

      return findBodyRefusal(
        { model: 'garden/moss-mini', credential: { kind: 'openrouter_key', ...pinned } },
        encoder.encode(body).buffer,
      );
    },
  };
}

test.each([
  ['the chosen model', null, '{"model":"garden/moss-mini"}'],
  [
    'the chosen model at the upstream it is pinned to',
    'shady',
    '{"model":"garden/moss-mini","provider":{"order":["shady"],"allow_fallbacks":false}}',
  ],
])('it lets out a request for %s', (_name, upstream, body) => {
  const ctx = setupTest();

  expect(ctx.readRefusal(upstream, body)).toBeNull();
});

test.each([
  ['another model', null, '{"model":"garden/fern-large"}', 'another model'],
  [
    'more models to fall back on',
    null,
    '{"model":"garden/moss-mini","models":["garden/fern"]}',
    'another upstream',
  ],
  [
    'an upstream that nobody pinned',
    null,
    '{"model":"garden/moss-mini","provider":{"order":["shady"],"allow_fallbacks":false}}',
    'another upstream',
  ],
  ['no upstream when one is pinned', 'shady', '{"model":"garden/moss-mini"}', 'another upstream'],
  [
    'a fallback from the pinned upstream',
    'shady',
    '{"model":"garden/moss-mini","provider":{"order":["shady"],"allow_fallbacks":true}}',
    'another upstream',
  ],
])('it refuses a request that names %s', (_name, upstream, body, named) => {
  const ctx = setupTest();

  expect(ctx.readRefusal(upstream, body)).toBe(
    `the request names ${named} than the one that was chosen`,
  );
});

test('it refuses a request that holds no JSON object', () => {
  const ctx = setupTest();

  expect(ctx.readRefusal(null, 'moss')).toBe('a model request holds a JSON object');
});
