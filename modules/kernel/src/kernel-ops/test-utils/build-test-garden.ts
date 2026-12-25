import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; name: string };
}

// What a test changes after an ask, such as the words a description draws.
export interface GardenView {
  label: string;
  basis?: string;

  // Declares that a bed must be ended, so nobody can forget one.
  readonly isBedEnded?: true;

  // Whether a forget of a bed widens access.
  readonly forgetWidens?: boolean;

  // The actor each impact of a plant was given, in order.
  impactActors?: string[];
}

// A feature for the kernel operations' tests: garden.plant plants a named bed, marks a bed named
// "gate" as widening access, and keeps a secret bed's result private.
export function buildTestGarden(view: GardenView) {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: {
      bed: {
        shortIDPrefix: 'bed',
        ...(view.isBedEnded === true ? { neverForgotten: true } : {}),
      },
    },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .addColumn('name', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const plant = kit.operation({
    description: 'Plants a new bed.',
    input: z.object({ name: z.string().min(1), secret: z.boolean().optional() }),
    output: z.object({ bedID: z.string(), name: z.string() }),
    impact: (input, tx) => {
      view.impactActors?.push(tx.action.actor.id);

      return {
        changesData: true,
        undoable: true,
        destinations: [],
        widensAccess: input.name === 'gate',
      };
    },
    describe: (input) => ({
      sentence: `Plant ${view.label} named ${input.name}.`,
      fields: [{ label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } }],
      ...(view.basis === undefined ? {} : { basis: view.basis }),
    }),
    apply: async (tx, input) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.bed-planted',
        subject: bed,
        copies: [],
        payload: { name: input.name },
      });

      return done({ bedID: bed.id, name: input.name });
    },
    isPrivate: (input) => input.secret === true,
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-planted'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      const name = z.object({ name: z.string() }).parse(event.data).name;

      await db.insertInto('garden_beds').values({ bed_id: event.subject.id, name }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
    },
  });

  return kit.feature({
    operations: { 'garden.plant': plant },
    projections: [beds],
    ...(view.forgetWidens === undefined
      ? {}
      : { forgetWidens: () => Promise.resolve(view.forgetWidens === true) }),
  });
}
