import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { runner, threads } from '@heynixie/threads';

interface BenchScope {
  readonly name: 'bench';
  readonly tables: object;
  readonly subjects: never;
}

// The thread that hears the reminders.
export const HOME = 'home';

// Owns the home thread, on the real threads service, and runs no step.
export function buildBenchFeature() {
  const kit = defineFeature<object>()({
    name: 'bench',
    subjects: {},
    migrations: [],
    uses: { home: runner<BenchScope>({ slots: 0, step: () => Promise.resolve() }) },
  });

  const home = kit.uses.home;

  return {
    feature: kit.feature({ operations: {} }),
    service: threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => ['reminders.list'],
      exchange: { limit: 4, tells: HOME },
    }),

    // Until it is open, a due reminder waits.
    openHome: (tx: WriteTx<BenchScope>) =>
      home.open(tx.wired, { id: HOME, name: 'Home', cause: [] }),
    readMessages: async (tx: ReadTx<BenchScope>) => {
      const heard = await home.readRecord(tx.wired, HOME, { limit: 10 });

      return heard.map((message) => ({ type: message.type, value: message.value }));
    },
  };
}
