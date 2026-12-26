import { defineFeature, done, field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { sql } from 'kysely';
import { z } from 'zod';

interface GardenTables {
  garden_plants: { plant_id: string };
}

const IMPACT = { changesData: true, undoable: true, destinations: [], widensAccess: false };

// What a task tells the conversation, in a sentence that its type writes.
const report = threads.messages.type({
  value: z.object({ words: z.string() }),
  formatWords: (shown) => `The task reports: ${shown.words}`,
});

// A line that the user's page alone draws, with no words.
const freshStart = threads.messages.type({ value: z.object({}), isForUser: true });

// Wakes a thread for a test, and stays out of its record.
const nudge = threads.messages.type({
  value: z.object({}),
  isForThread: true,
  formatWords: () => 'Go on.',
});

const POST = z.object({ threadID: z.string(), words: z.string() });
const LOOK = z.object({ bed: z.string() });
const SEEN = z.object({ seen: z.string() });
const PULL = z.object({ plant: field.subject(['garden.plant']) });

// The user's own client, a tool that a thread uses, and plants that a moment can link to.
export function buildGarden() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { plant: { shortIDPrefix: 'pla', forget: 'plain' } },
    migrations: [
      {
        name: 'create-plants',
        up: async (db) => {
          await sql`CREATE TABLE garden_plants (plant_id TEXT PRIMARY KEY) STRICT`.execute(db);
        },
      },
    ],
    uses: { messages: threads.messages.use({ report, freshStart, nudge }) },
  });

  const messages = kit.uses.messages;

  const feature = kit.feature({
    operations: {
      'garden.post': kit.operation({
        description: 'Says something to a thread.',
        input: POST,
        output: z.null(),
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Say something', fields: [] }),
        apply: async (tx, input) => {
          await messages.deliver(tx.wired, input.threadID, 'text', {
            key: tx.action.id,
            value: { text: input.words },
            copies: [],
            wake: false,
            from: { action: tx.action },
          });

          return done(null);
        },
      }),
      'garden.look': kit.operation({
        description: 'Looks at a bed.',
        input: LOOK,
        output: SEEN,
        impact: () => ({ ...IMPACT, changesData: false }),
        describe: () => ({ sentence: 'Look at a bed', fields: [] }),
        apply: (_tx, input) => Promise.resolve(done({ seen: `${input.bed} is dry` })),
      }),
      'garden.pull': kit.operation({
        description: 'Forgets a plant.',
        input: PULL,
        output: z.null(),
        impact: () => ({ ...IMPACT, undoable: false }),
        describe: () => ({ sentence: 'Forget a plant', fields: [] }),
        apply: async (tx, input) => {
          await tx.forget({ type: 'garden.plant', id: input.plant.id });

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'plants',
        version: 1,
        kinds: ['garden.planted'],
        reset: async (db) => {
          await db.deleteFrom('garden_plants').execute();
        },
        apply: async (db, event) => {
          await db.insertInto('garden_plants').values({ plant_id: event.subject.id }).execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('garden_plants').where('plant_id', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  return { feature, messages, toPlant: (id: string): SubjectRef => ({ type: 'garden.plant', id }) };
}
