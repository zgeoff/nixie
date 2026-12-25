import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { Actor, Scope } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildChores } from '../test-utils/build-chores.ts';
import { buildLetters } from '../test-utils/build-letters.ts';
import { threads } from '../threads.ts';
import type { When } from '../types.ts';

interface PondTables {
  pond_ponds: { pond_id: string; name: string };
}

interface PondScope extends Scope {
  readonly name: 'pond';
  readonly tables: PondTables;
  readonly subjects: never;
}

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const frogs = threads.messages.type({ value: z.object({ count: z.int() }) });

  const offers = {
    frogs: {
      description: 'Frogs come.',
      match: z.object({ pondID: z.string().optional() }),
      whileRunning: 'count',
      message: frogs,
    },
  } as const;

  // A source that names its ponds by ID, so only a read of its own table finds a pond's name.
  const pond = defineFeature<PondTables>()({
    name: 'pond',
    subjects: {},
    migrations: [
      {
        name: 'create-ponds',
        up: async (db) => {
          await sql`CREATE TABLE pond_ponds (pond_id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT`.execute(
            db,
          );

          await sql`INSERT INTO pond_ponds VALUES ('pond-1', 'East pond')`.execute(db);
        },
      },
    ],
    uses: {
      messages: threads.messages.use({ frogs }),
      triggers: threads.triggers.offer<PondScope, typeof offers>({
        offers,
        readMatchWords: async (tx, asked, zone) => {
          const row = await tx.db
            .selectFrom('pond_ponds')
            .select('name')
            .where('pond_id', '=', asked.match.pondID ?? '')
            .executeTakeFirst();

          return row === undefined ? null : `${asked.name} at the ${row.name} (${zone})`;
        },
      }),
    },
  });

  const chores = buildChores({ workOn: () => 'over' });

  const service = threads.create({
    actorID: assistant.id,
    userID: user.id,
    homeZone: 'Australia/Sydney',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const host = await startTestHost({
    features: [
      chores.feature,
      pond.feature({ operations: {} }),
      buildLetters({ readLetters: () => [] }),
    ],
    services: [service],
    actors: [user, assistant],
  });

  return {
    describeWhen: (when: When) =>
      host.read(chores.feature, (tx) => chores.waits.describe(tx.wired, when)),
  };
}

test.each([
  {
    name: "the feature's own words, from its own table and in the user's zone",
    when: { on: 'pond.frogs', match: { pondID: 'pond-1' } },
    words: 'frogs at the East pond (Australia/Sydney)',
  },
  {
    name: 'the description when the feature has no words for the match',
    when: { on: 'pond.frogs', match: {} },
    words: 'Frogs come.',
  },
  {
    name: 'the description when the feature words none of its triggers',
    when: { on: 'letters.arrived', match: { sender: 'robin' } },
    words: 'A letter arrives.',
  },
  {
    name: 'null when the match no longer fits the trigger',
    when: { on: 'pond.frogs', match: { pondID: 7 } },
    words: null,
  },
  {
    name: 'null when nothing offers the trigger',
    when: { on: 'pond.newts', match: {} },
    words: null,
  },
])('it gives $name', async (row) => {
  const ctx = await setupTest();
  const words = await ctx.describeWhen(row.when);

  expect(words).toBe(row.words);
});
