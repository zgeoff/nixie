import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import type { ShortIDs, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveToolInput } from './resolve-tool-input.ts';

function setupTest(known: Readonly<Record<string, SubjectRef>>) {
  const shortIDs: ShortIDs = {
    readShortID: () => Promise.resolve(null),
    resolve: (shortID) => Promise.resolve(known[shortID] ?? null),
  };

  const plants = z.array(field.id('garden.plant'));
  const schema = z.toJSONSchema(z.strictObject({ plants, source: field.subject() }));

  return {
    resolve: (input: unknown) => resolveToolInput(schema, input, shortIDs, 'Australia/Sydney'),
  };
}

test('it resolves an imported v1 short ID beside a short ID of the new shape', async () => {
  const ctx = setupTest({
    k3x9m2p7qa: { type: 'garden.plant', id: 'plant-1' },
    plt_3k9a: { type: 'garden.plant', id: 'plant-2' },
    m8q2w4z6xc: { type: 'garden.bed', id: 'bed-1' },
  });

  const translated = await ctx.resolve({
    plants: ['k3x9m2p7qa', 'plt_3k9a'],
    source: 'm8q2w4z6xc',
  });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: { plants: ['plant-1', 'plant-2'], source: { type: 'garden.bed', id: 'bed-1' } },
  });
});
