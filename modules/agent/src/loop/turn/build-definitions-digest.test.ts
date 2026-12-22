import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { buildDefinitionsDigest } from './build-definitions-digest.ts';

function setupTest() {
  return {
    buildDigest: (inputSchema: JsonObject) =>
      buildDefinitionsDigest(
        { fingerprint: (value) => value },
        {
          system: 'You tend a garden.',
          tools: [{ name: 'garden_dig', description: 'Digs a bed.', inputSchema }],
        },
      ),
  };
}

test('it gives the same digest when a schema lists its keys in another order', () => {
  const ctx = setupTest();

  const first = ctx.buildDigest({
    type: 'object',
    properties: { bed: { type: 'string', minLength: 1 }, depth: { type: 'number' } },
  });

  const second = ctx.buildDigest({
    properties: { depth: { type: 'number' }, bed: { minLength: 1, type: 'string' } },
    type: 'object',
  });

  expect(second).toBe(first);
});

test('it gives another digest when a schema lists its values in another order', () => {
  const ctx = setupTest();
  const first = ctx.buildDigest({ enum: ['north', 'south'] });
  const second = ctx.buildDigest({ enum: ['south', 'north'] });

  expect(second).not.toBe(first);
});
