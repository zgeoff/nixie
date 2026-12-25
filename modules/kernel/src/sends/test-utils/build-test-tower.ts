import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { Feature } from '../../types.ts';
import { whenDone } from './when-done.ts';

// What the bell reaches outside for, which a test sets: whether the tower brings the bell now, what
// its describe gives as the basis, and what one ring does.
export interface Belfry {
  isBellUp: boolean;
  basis: string;
  ring: (tune: string, signal: AbortSignal) => Promise<string>;

  // Runs in the bell's impact, so a throw here is an impact that fails.
  weigh?: () => void;

  // The one tune the bell's input takes now, for an input that a later version of the bell refuses.
  onlyTune?: string;
}

// A feature that brings a bell, whose ring is a send, while the test keeps it up, so the bell's
// operation comes and goes as one a connected server brings would.
export function buildTestTower(belfry: Belfry) {
  const kit = defineFeature()({
    name: 'tower',
    subjects: { visit: { shortIDPrefix: 'vis', forget: 'plain' } },
    migrations: [],
  });

  return kit.feature({
    operations: {},
    features: () => (belfry.isBellUp ? [buildBell(belfry)] : []),
    usableBy: ['you'],
  });
}

const TUNE = z.object({ tune: z.string() });

function buildBell(belfry: Belfry): Feature {
  const kit = defineFeature()({ name: 'bell', subjects: {}, migrations: [] });

  const ring = kit.operation({
    description: 'Rings a tune on the bell.',
    input: z.object({
      tune: z.string().refine((tune) => belfry.onlyTune === undefined || belfry.onlyTune === tune),
    }),
    output: z.string(),
    impact: () => {
      belfry.weigh?.();

      return {
        changesData: false,
        undoable: false,
        destinations: [{ kind: 'host', id: 'bell.test' }],
        widensAccess: false,
        uses: [],
        price: 0,
      };
    },
    describe: (input) => ({
      sentence: `Ring the ${input.tune} tune.`,
      fields: [{ label: 'Tune', value: input.tune }],
      basis: belfry.basis,
    }),
    apply: (tx, input) => tx.send({ tune: input.tune }),
    send: {
      intent: TUNE,
      attempt: (intent, context) => belfry.ring(intent.tune, context.signal),
      retry: { kind: 'repeatable' },
      record: (_tx, _intent, outcome) =>
        whenDone(outcome, (sent) => Promise.resolve(done(String(sent)))),
    },
  });

  return kit.feature({ operations: { 'bell.ring': ring } });
}
