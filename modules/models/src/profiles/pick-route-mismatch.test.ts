import { expect, test } from 'bun:test';
import { pickRouteMismatch } from './pick-route-mismatch.ts';

test.each([
  ['no route fields', {}, null],
  [
    'the binding route repeated',
    { api: 'orchard-messages', baseURL: 'https://models.orchard.test/v1', credential: 'api_key' },
    null,
  ],
  ['another api', { api: 'orchard-plan' }, 'api'],
  ['another origin', { baseURL: 'https://models.elsewhere.test/v1' }, 'baseURL'],
  ['another path on the same origin', { baseURL: 'https://models.orchard.test/v2' }, 'baseURL'],
  ['another credential kind', { credential: 'claude_plan' }, 'credential'],
  ['no mismatch for a trailing slash', { baseURL: 'https://models.orchard.test/v1/' }, null],
] as const)('it finds %s', (_name, input, expected) => {
  const route = {
    api: 'orchard-messages',
    baseURL: 'https://models.orchard.test/v1',
    model: 'orchard-large',
    credential: { kind: 'api_key' },
  };

  expect(pickRouteMismatch(input, route)).toBe(expected);
});
