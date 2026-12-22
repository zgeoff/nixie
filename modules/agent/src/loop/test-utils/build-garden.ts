import { defineFeature, done } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { agent } from '../service/agent.ts';
import type { ModelRequestEnd, ModelTurnEnd } from '../service/types.ts';
import type { GardenHooks, GardenOptions, GardenStart } from './types.ts';

export interface GardenParts {
  readonly options: GardenOptions;
  readonly hooks: GardenHooks;
  readonly dug: string[];
  readonly looks: { count: number };
  readonly facts: GardenStart;
  readonly turnEnds: ModelTurnEnd[];
  readonly requestEnds: ModelRequestEnd[];
}

const BED = z.object({ bed: z.string() });

interface GardenTables {
  readonly garden_log: { seq: number; line: string };
}

interface GardenScope {
  readonly name: 'garden';
  readonly tables: GardenTables;
  readonly subjects: 'garden.season' | 'garden.bed';
}

// The garden's feature: it digs, plants and looks over beds, and keeps a line for each reply and each
// end of a turn.
export function buildGarden(parts: GardenParts) {
  const options = parts.options;
  const hooks = parts.hooks;
  const dug = parts.dug;
  const facts = parts.facts;
  const onRequestEnded = options.onRequestEnded;

  const work = agent.modelThreads.use<GardenScope>({
    slots: options.slots ?? 1,
    renderSystem: () => Promise.resolve(hooks.persona ?? facts.persona),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    onReplied: async (tx, reply) => {
      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: { line: `said: ${reply.text}` },
      });

      await hooks.replied?.();

      return [];
    },
    onTurnEnded: async (tx, end) => {
      parts.turnEnds.push(end);

      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: {
          line: end.failure === null ? `turn ${end.outcome}` : `turn failed: ${end.failure.text}`,
        },
      });
    },
    onRequestEnded: (_tx, end) => {
      parts.requestEnds.push(end);

      return Promise.resolve(onRequestEnded?.(end) ?? 'go-on');
    },
  });

  const messages = threads.messages.use({});

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { season: { shortIDPrefix: 'sea' }, bed: { shortIDPrefix: 'bed' } },
    migrations: [
      {
        name: 'create-log',
        up: (db) =>
          db.schema
            .createTable('garden_log')
            .addColumn('seq', 'integer', (column) => column.primaryKey())
            .addColumn('line', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
    uses: { messages, work },
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Dig the ${input.bed} bed`, fields: [] }),
    prepare: async (input) => {
      dug.push(input.bed);

      await hooks.digging?.();

      return input.bed;
    },
    apply: async (tx, _input, bed) => {
      if (hooks.quotes !== undefined) {
        await tx.append({
          kind: 'garden.logged',
          subject: tx.newSubject('garden.bed'),
          references: hooks.quotes.map((target) => ({ role: 'copies', target })),
          clear: { line: `dug: ${bed}` },
        });
      }

      return done(`The ${bed} bed is dug.`);
    },

    // The result quotes only what the dig copied, and never the log line it wrote.
    sources: (_output, touched) => touched.filter((subject) => subject.type !== 'garden.bed'),
  });

  const plant = kit.operation({
    description: 'Plants a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Plant the ${input.bed} bed`, fields: [] }),
    apply: (_tx, input) => done(`The ${input.bed} bed is planted.`),
  });

  const look = kit.operation({
    description: 'Looks over the garden.',
    input: z.object({}),
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Look over the garden', fields: [] }),
    apply: () => {
      parts.looks.count += 1;

      return done(`The beans are up, on look ${String(parts.looks.count)}.`);
    },
  });

  const log = kit.projection({
    name: 'log',
    version: '1',
    kinds: ['garden.logged'],
    reset: async (db) => {
      await db.deleteFrom('garden_log').execute();
    },
    apply: async (db, event) => {
      const logged = z.object({ line: z.string() }).parse(event.clear);

      await db.insertInto('garden_log').values({ seq: event.seq, line: logged.line }).execute();
    },
    forget: () => Promise.resolve(),
  });

  const feature = kit.feature({
    operations: {
      'garden.dig': dig,
      'garden.look': look,
      ...(facts.hasPlanting ? { 'garden.plant': plant } : {}),
    },
    projections: [log],
  });

  return { feature, work, messages };
}

function pickImpact() {
  return {
    changesData: true,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };
}
