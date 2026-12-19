import { defineFeature } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { messages, triggers } from '@heynixie/threads';
import { z } from 'zod';

interface PondScope extends Scope {
  readonly name: 'pond';
  readonly tables: object;
  readonly subjects: never;
}

// A source that came later than everything that waits.
export function createPondSource() {
  const kit = defineFeature<object>()({
    name: 'pond',
    subjects: {},
    migrations: [],
    uses: {
      threads: messages({}),
      triggers: triggers<PondScope>({
        offers: {
          frogs: { description: 'Frogs come.', match: z.object({}), whileRunning: 'count' },
        },
      }),
    },
  });

  return {
    feature: kit.feature({ operations: {} }),
    come: kit.port(async (tx) => {
      const heard = await kit.uses.triggers.fire(tx.wired, 'frogs', {
        atMs: tx.nowMs,
        fits: () => true,
      });

      for (const hearing of heard) {
        await kit.uses.threads.deliver(tx.wired, hearing.threadID, 'text', {
          key: 'frogs',
          value: { text: 'three frogs', files: [] },
          copies: [],
          wake: hearing.wake,
        });
      }
    }),
  };
}
