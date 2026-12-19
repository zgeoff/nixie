import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { runner, waits } from '@heynixie/threads';
import { z } from 'zod';
import { describe } from './create-chores-feature.ts';

interface HomeScope extends Scope {
  readonly name: 'home';
  readonly tables: object;
  readonly subjects: never;
}

const HOME = 'home';
const WATCHED = z.object({ key: z.string() });
const WHY = z.object({ reason: z.string() });

const WATCH = WATCHED.extend({
  when: field.trigger(),
  atMostEveryMs: z.int().optional(),
  untilMs: field.time().optional(),
});

// A stand-in for the conversation, which can ask to be told of anything that happens.
export function createHomeFeature(onHeard: (words: readonly string[]) => void) {
  const kit = defineFeature<object>()({
    name: 'home',
    subjects: {},
    migrations: [],
    uses: {
      work: runner<HomeScope>({
        slots: 1,
        step: async (step) => {
          const unread = await step.unread();

          await step.commit((tx) => tx.take(unread));

          onHeard(unread.map((message) => describe(message)));
        },
      }),
      waits: waits<HomeScope>({ fired: () => Promise.resolve(HOME) }),
    },
  });

  const feature = kit.feature({
    operations: {
      'home.watch': kit.operation({
        description: 'Tells you here when something happens.',
        input: WATCH,
        output: WATCHED,
        refusal: WHY,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Watch for something', fields: [] }),
        apply: async (tx, input) => {
          const set = await kit.uses.waits.set(tx.wired, {
            key: input.key,
            when: input.when,
            cause: tx.action.cause,
            ...(input.atMostEveryMs === undefined ? {} : { windowMs: input.atMostEveryMs }),
            ...(input.untilMs === undefined ? {} : { untilMs: input.untilMs }),
          });

          return set.kind === 'refused' ? refuse({ reason: set.reason }) : done({ key: input.key });
        },
      }),
    },
  });

  return {
    feature,
    open: kit.port((tx) => kit.uses.work.open(tx.wired, { id: HOME, name: HOME, cause: [] })),
  };
}
