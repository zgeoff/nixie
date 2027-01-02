import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature } from '@heynixie/kernel';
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
  const kernelPorts = createKernelPorts();
  const fields = z.array(z.object({ label: z.literal('Waits for'), value: z.string() }));
  const drawn = z.object({ fields });
  const description = z.object({ value: drawn });
  const card = z.object({ description });
  const cards = z.object({ value: z.array(card) });
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const frogs = threads.messages.type({ value: z.object({ count: z.int() }) });

  const offers = {
    frogs: {
      description: 'Frogs come.',
      match: z.object({ pondID: z.string().optional() }),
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

  const chores = buildChores();

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: assistant.id,
    isUserMessage: (id) => id === user.id,
    homeZone: 'Australia/Sydney',
    operationsFor: () => ['threads.wait', 'pond.frogs', 'letters.arrived'],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [
      chores.feature,
      pond.feature({ operations: {} }),
      buildLetters({ readLetters: () => [] }),
    ],
    services: [service],
    actors: [user, assistant],
    policy: (_wired, action) =>
      Promise.resolve({
        kind: action.operation === 'threads.wait' ? 'ask' : 'allow',
        reason: { text: 'as the test says', credits: [] },
      }),
  });

  await host.write(chores.feature, (tx) =>
    chores.work.open(tx.wired, { id: 'chores/a', cause: [] }),
  );

  return {
    // Asks for the wait, and reads what the card that asks the user says it waits for.
    askWait: async (when: When) => {
      await host.host
        .capability(assistant, ['threads.wait'], {
          cause: [{ type: 'threads.thread', id: 'chores/a' }],
        })
        .actByName('threads.wait', { when });

      const questions = await host.capability().actByName('kernel.questions', {});

      return cards
        .parse(questions)
        .value.flatMap((question) => question.description.value.fields.map((field) => field.value));
    },
  };
}

test.each([
  {
    name: "in the feature's own words, from its own table and in the user's zone",
    when: { on: 'pond.frogs', match: { pondID: 'pond-1' } },
    words: 'frogs at the East pond (Australia/Sydney)',
  },
  {
    name: 'by its name and match when the feature has no words for the match',
    when: { on: 'pond.frogs', match: {} },
    words: 'pond.frogs {}',
  },
  {
    name: 'by its name and match when the feature words none of its triggers',
    when: { on: 'letters.arrived', match: { sender: 'robin' } },
    words: 'letters.arrived {"sender":"robin"}',
  },
])('it asks you about a wait $name', async (row) => {
  const ctx = await setupTest();
  const asked = await ctx.askWait(row.when);

  expect(asked).toStrictEqual([row.words]);
});
