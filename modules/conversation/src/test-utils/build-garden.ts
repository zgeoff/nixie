import type { Deliver } from '@heynixie/agent';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

interface GardenTables {
  garden_notes: { note_id: string };
}

const fileSchema = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.number(),
  mediaType: z.string(),
});

const receivedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('accepted'), receipt: z.string() }),
  z.object({ kind: z.literal('wait'), reason: z.string() }),
]);

const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

// A stand-in sender that knows nothing of the conversation. garden.send records a note and delivers
// its text in the same transaction, and throws when asked, as a sender whose later write failed.
// garden.forget erases the note, which the delivery copied.
export function buildGarden(deliver: Deliver) {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('garden_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const notes = kit.projection({
    name: 'notes',
    version: '1',
    kinds: ['garden.noted'],
    reset: async (db) => {
      await db.deleteFrom('garden_notes').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('garden_notes')
        .values({ note_id: event.subject.id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    },
    forget: () => Promise.resolve(),
  });

  const send = kit.operation({
    description: 'Notes a reading and delivers its text.',
    input: z.object({
      key: z.string(),
      text: z.string(),
      noteID: z.string(),
      failAfter: z.boolean(),
      file: fileSchema.optional(),
    }),
    output: receivedSchema,
    impact: () => inside,
    describe: (input) => ({
      sentence: 'Note a reading',
      fields: [{ label: 'Text', value: input.text }],
    }),
    apply: async (tx, input) => {
      const subject = { type: 'garden.note' as const, id: input.noteID };

      await tx.append({ kind: 'garden.noted', subject, payload: { text: input.text } });

      const received = await deliver(tx.wired, {
        key: input.key,
        text: input.text,
        source: subject,
        ...(input.file === undefined ? {} : { file: input.file }),
      });

      if (input.failAfter) {
        throw new Error('sender failed after delivery');
      }

      return done(received);
    },
  });

  const forget = kit.operation({
    description: 'Forgets a note.',
    input: z.object({ noteID: z.string() }),
    output: z.object({ erasedEvents: z.int(), erasedResults: z.int() }),
    impact: () => inside,
    describe: () => ({ sentence: 'Forget a note', fields: [] }),
    apply: async (tx, input) => {
      const erased = await tx.forget({ type: 'garden.note', id: input.noteID });

      return done(erased);
    },
  });

  return kit.feature({
    operations: { 'garden.send': send, 'garden.forget': forget },
    projections: [notes],
  });
}
