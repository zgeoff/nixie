import { expect, test } from 'bun:test';
import { z } from 'zod';
import { identityClearSchema } from '../schema/identity-clear-schema.ts';
import { MIGRATE_ACTOR_SOURCE } from './migrate-actor-source.ts';

test.each([
  { original: true, actorSource: 'installation' },
  { original: false, actorSource: 'registry' },
])('it preserves the actor and grant of a profile from the $actorSource', (example) => {
  const actorSource = example.actorSource;

  const old = z
    .record(z.string(), z.json())
    .parse(
      JSON.parse(
        `{"actorID":"keeper","isOriginal":${String(example.original)},"clonedFrom":null,"lifetimeID":"grant","version":1}`,
      ),
    );

  const migrated = MIGRATE_ACTOR_SOURCE.up({ clear: old, payload: null });

  expect({ event: migrated, identity: identityClearSchema.parse(migrated.clear) }).toStrictEqual({
    event: {
      clear: {
        actorID: 'keeper',
        actorSource,
        clonedFrom: null,
        lifetimeID: 'grant',
        version: 1,
      },
      payload: null,
    },
    identity: { actorID: 'keeper', actorSource, clonedFrom: null, lifetimeID: 'grant' },
  });
});
