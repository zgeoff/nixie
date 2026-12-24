import { expect, test } from 'bun:test';
import { parseModelBody } from './parse-model-body.ts';

function setupTest() {
  const encoder = new TextEncoder();

  return {
    // Reads a body that asks for garden/moss-mini, pinned to one upstream when the test names it.
    parseBody: (upstream: string | null, body: string) => {
      const pinned = upstream === null ? {} : { upstream };

      return parseModelBody(
        {
          api: 'anthropic-messages',
          model: 'garden/moss-mini',
          credential: { kind: 'openrouter_key', ...pinned },
          cacheLifetime: 'short',
        },
        encoder.encode(body).buffer,
      );
    },
  };
}

test.each([
  [
    'the chosen model',
    null,
    '{"model":"garden/moss-mini","messages":[],"max_tokens":100,"stream":true}',
  ],
  [
    'the chosen model at the upstream it is pinned to',
    'shady',
    '{"model":"garden/moss-mini","messages":[],"max_tokens":100,"stream":true,"provider":{"order":["shady"],"allow_fallbacks":false}}',
  ],
])('it lets out a request for %s', (_name, upstream, body) => {
  const ctx = setupTest();

  expect(ctx.parseBody(upstream, body)).toStrictEqual({ kind: 'taken', body });
});

test.each([
  ['another model', null, '{"model":"garden/fern-large"}', 'another model'],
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

  expect(ctx.parseBody(upstream, body)).toStrictEqual({
    kind: 'refused',
    reason: `the request names ${named} than the one that was chosen`,
  });
});

test('it refuses a request that holds no JSON object', () => {
  const ctx = setupTest();

  expect(ctx.parseBody(null, 'moss')).toStrictEqual({
    kind: 'refused',
    reason: 'a model request holds a JSON object',
  });
});

test.each([
  ['models', '"models":["garden/fern"]'],
  [
    'tools.0.type',
    '"tools":[{"type":"web_search","name":"dig","description":"","input_schema":{}}]',
  ],
])('it names the place %s that differs from what nixie sends', (place, added) => {
  const ctx = setupTest();

  const parsed = ctx.parseBody(
    null,
    `{"model":"garden/moss-mini","messages":[],"max_tokens":100,"stream":true,${added}}`,
  );

  expect(parsed).toStrictEqual({
    kind: 'refused',
    reason: `the request differs at ${place} from any that nixie sends`,
  });
});
