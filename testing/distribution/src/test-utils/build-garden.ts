import { agent } from '@heynixie/agent';
import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { threads } from '@heynixie/threads';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Given } from '../types.ts';

interface GardenTables {
  garden_beds: { seq: number; bed: string };
}

interface GardenScope {
  readonly name: 'garden';
  readonly tables: GardenTables;
  readonly subjects: 'garden.bed';
}

const BED = z.object({ bed: z.string().min(1) });
const NOTE = z.object({ words: z.string() });

interface GardenOptions {
  // Holds a watering inside its write until the test lets it go.
  readonly waitToWater?: () => Promise<void>;
}

// An invented feature: it waters beds, keeps which ones, searches what was sown, sends a note to the
// thread that the distribution gives it, and asks a model about a bed.
export function buildGarden(given: Given, options: GardenOptions = {}) {
  const note = threads.messages.type({ value: NOTE });
  const questions = agent.asks.use<GardenScope>();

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
    uses: {
      messages: threads.messages.use({ note }),
      questions,
      sown: search.use({
        declarations: [{ kind: 'garden.sown', keywords: (_data, clear) => readWords(clear) }],
      }),
    },
  });

  const water = kit.operation({
    description: 'Waters a bed.',
    input: BED,
    refusal: z.literal('covered'),
    describeRefusal: () => 'The bed is covered.',
    check: (input) => (input.bed === 'covered' ? refuse('covered' as const) : undefined),
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({
      sentence: `Water the ${input.bed} bed`,
      fields: [{ label: 'Bed', value: input.bed, edit: { kind: 'text', path: ['bed'] } }],
    }),
    apply: async (tx, input) => {
      await options.waitToWater?.();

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

  const advise = kit.operation({
    description: 'Asks a model what to plant in a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Ask what to plant', fields: [] }),
    prepare: (input, context) =>
      kit.uses.questions.ask({
        role: 'small',
        system: 'You know gardens.',
        prompt: `What goes in the ${input.bed} bed?`,
        maxTokens: 100,
        signal: context.signal,
      }),
    apply: (_tx, _input, answered) => {
      const advice = answered.kind === 'answered' ? answered.text : answered.reason;

      return done(advice);
    },
  });

  const sow = kit.operation({
    description: 'Records what was sown.',
    input: NOTE,
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Record what was sown', fields: [] }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'garden.sown',
        subject: tx.newSubject('garden.bed'),
        clear: { words: input.words },
      });

      return done(input.words);
    },
  });

  const find = kit.operation({
    description: 'Counts the sowings that match the words.',
    input: NOTE,
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Search what was sown', fields: [] }),
    apply: (_tx, input) => {
      const found = kit.uses.sown.readHits({
        text: input.words,
        query: { kind: 'none', reason: 'no-encoder' },
        limit: 10,
        minSimilarity: 1,
      });

      return done(found.hits.length);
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
    operations: {
      'garden.water': water,
      'garden.note': send,
      'garden.watered': watered,
      'garden.advise': advise,
      'garden.sow': sow,
      'garden.find': find,
    },
    projections: [beds],
  });

  return { features: [feature] as const };
}

function readWords(clear: JsonObject): string | null {
  const words = clear['words'];

  return typeof words === 'string' ? words : null;
}

function pickImpact() {
  return { changesData: true, undoable: true, destinations: [], widensAccess: false };
}
