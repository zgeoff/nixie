import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { AttemptContext, Contact, Destination, ProbeContext } from '../types.ts';

type Crossing = Omit<AttemptContext, 'read' | 'write'>;

type Look = Omit<ProbeContext, 'read'>;

// The harbour a test plays: the places the ferry names for each route, and how each crossing goes.
export interface Harbour {
  readonly places: Map<
    string,
    { destinations?: readonly Destination[]; contacts?: readonly Contact[] | 'any' }
  >;
  cross: (route: string, context: Crossing) => Promise<string>;
  look: (route: string, context: Look) => Promise<'landed' | 'missing' | 'unknown'>;

  // Each route a crossing began on, in order.
  readonly crossings: string[];
}

// A feature whose send names the places the test gives its route. ferry.watch names places and sends
// nothing.
export function buildTestFerry(harbour: Harbour) {
  const kit = defineFeature<object>()({ name: 'ferry', subjects: {}, migrations: [] });
  const input = z.object({ route: z.string() });

  const impact = (route: string) => ({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: [],
    ...harbour.places.get(route),
  });

  const cross = kit.operation({
    description: 'Crosses the water.',
    input,
    output: z.object({ log: z.string() }),
    impact: (crossing) => ({ ...impact(crossing.route), uses: [], price: 0 }),
    describe: (crossing) => ({
      sentence: `Cross by ${crossing.route}.`,
      fields: [{ label: 'Route', value: crossing.route, edit: { path: ['route'], kind: 'text' } }],
    }),
    apply: (tx, crossing) => tx.send(crossing),
    send: {
      intent: input,
      retry: { kind: 'never' },
      waitMs: 0,
      attempt: (crossing, context) => {
        harbour.crossings.push(crossing.route);

        return harbour.cross(crossing.route, context);
      },
      probe: async (crossing, context) => {
        const found = await harbour.look(crossing.route, context);

        return found === 'landed' ? { kind: 'landed', sent: 'looked' } : { kind: found };
      },
      record: (_tx, _intent, outcome) => {
        const log = outcome.kind === 'done' ? outcome.sent : null;
        const answer = log === null ? undefined : done({ log });

        return Promise.resolve(answer);
      },
    },
  });

  const watch = kit.operation({
    description: 'Watches a route from now on.',
    input,
    output: z.null(),
    impact: (crossing) => impact(crossing.route),
    describe: (crossing) => ({ sentence: `Watch ${crossing.route}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  return kit.feature({ operations: { 'ferry.cross': cross, 'ferry.watch': watch } });
}
