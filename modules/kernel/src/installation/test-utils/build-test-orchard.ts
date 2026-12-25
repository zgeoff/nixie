import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

interface OrchardTables {
  readonly orchard_trees: { tree_id: string; name: string };
}

// Counts each outside call the orchard's send makes.
interface OrchardCalls {
  attempts: number;
  probes: number;
}

export interface OrchardOptions {
  readonly calls: OrchardCalls;

  // The trees projection throws on reset, so a start that rebuilds it fails.
  readonly failsReset: boolean;
}

// A feature for the installation's tests: orchard.plant writes a tree and sends nothing, and
// orchard.post declares a send whose attempts and probes the calls count.
export function buildTestOrchard(options: OrchardOptions) {
  const kit = defineFeature<OrchardTables>()({
    name: 'orchard',
    subjects: { tree: { shortIDPrefix: 'tre', forget: 'plain' } },
    migrations: [
      {
        name: 'create-trees',
        up: (db) =>
          db.schema
            .createTable('orchard_trees')
            .addColumn('tree_id', 'text', (column) => column.primaryKey())
            .addColumn('name', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const plant = kit.operation({
    description: 'Plants a tree.',
    input: z.object({ name: z.string().min(1) }),
    output: z.object({ treeID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant a tree named ${input.name}.`, fields: [] }),
    apply: async (tx, input) => {
      const tree = tx.newSubject('orchard.tree');

      await tx.append({
        kind: 'orchard.tree-planted',
        subject: tree,
        copies: [],
        payload: { name: input.name },
      });

      return done({ treeID: tree.id });
    },
  });

  const post = kit.operation({
    description: 'Posts a note about a tree to a neighbour.',
    input: z.object({ text: z.string().min(1) }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'neighbour', id: 'next-door' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Post "${input.text}".`, fields: [] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      attempt: () => {
        options.calls.attempts += 1;

        return Promise.resolve(null);
      },
      probe: () => {
        options.calls.probes += 1;

        return Promise.resolve({ kind: 'missing' as const });
      },
      retry: { kind: 'repeatable' },
      record: () => Promise.resolve(),
    },
  });

  const trees = kit.projection({
    name: 'trees',
    version: 1,
    kinds: ['orchard.tree-planted'],
    reset: async (db) => {
      if (options.failsReset) {
        throw new Error('the trees projection could not reset');
      }

      await db.deleteFrom('orchard_trees').execute();
    },
    apply: async (db, event) => {
      const name = z.object({ name: z.string() }).parse(event.data).name;

      await db.insertInto('orchard_trees').values({ tree_id: event.subject.id, name }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('orchard_trees').where('tree_id', '=', event.subject.id).execute();
    },
  });

  return kit.feature({
    operations: { 'orchard.plant': plant, 'orchard.post': post },
    projections: [trees],
  });
}
