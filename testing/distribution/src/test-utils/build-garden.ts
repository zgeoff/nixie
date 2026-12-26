import { defineFeature, done } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Given } from '../types.ts';

interface GardenTables {
  garden_beds: { seq: number; bed: string };
}

const BED = z.object({ bed: z.string().min(1) });
const NOTE = z.object({ words: z.string() });

// An invented feature: it waters beds, keeps which ones, and sends a note to the thread that the
// distribution gives it.
export function buildGarden(given: Given) {
  const note = threads.messages.type({ value: NOTE });

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: async (db) => {
          await sql`CREATE TABLE garden_beds (seq INTEGER PRIMARY KEY, bed TEXT NOT NULL) STRICT`.execute(
            db,
          );
        },
      },
    ],
    uses: { messages: threads.messages.use({ note }) },
  });

  const water = kit.operation({
    description: 'Waters a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Water the ${input.bed} bed`, fields: [] }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'garden.watered',
        subject: tx.newSubject('garden.bed'),
        clear: { bed: input.bed },
      });

      return done(input.bed);
    },
  });

  const send = kit.operation({
    description: 'Sends a note about the garden.',
    input: NOTE,
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Send a note', fields: [] }),
    apply: async (tx, input) => {
      await kit.uses.messages.deliver(tx.wired, given.threadID, 'note', {
        key: tx.newID(),
        value: input,
        copies: [],
        wake: true,
      });

      return done(input.words);
    },
  });

  const watered = kit.operation({
    description: 'Lists the beds that were watered, oldest first.',
    input: z.object({}),
    output: z.array(z.string()),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'List the watered beds', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('garden_beds').select('bed').orderBy('seq').execute();

      return done(rows.map((row) => row.bed));
    },
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.watered'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('garden_beds')
        .values({ seq: event.seq, bed: BED.parse(event.clear).bed })
        .execute();
    },
    forget: () => Promise.resolve(),
  });

  const feature = kit.feature({
    operations: { 'garden.water': water, 'garden.note': send, 'garden.watered': watered },
    projections: [beds],
  });

  return { features: [feature] as const };
}

function pickImpact() {
  return { changesData: true, undoable: true, destinations: [], widensAccess: false };
}
