import { defineFeature, done } from '@heynixie/kernel';
import type { Scope, WriteTx } from '@heynixie/kernel';
import { timer } from '@heynixie/scheduling';
import type { DueTime } from '@heynixie/scheduling';
import { messages } from '@heynixie/threads';
import { z } from 'zod';

const BELL = z.object({ threadID: z.string(), words: z.string() });
const NEW = BELL.extend({ inSeconds: z.int().min(1) });
const SET = z.object({ atMs: z.number() });
const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };

interface BellsScope extends Scope {
  readonly name: 'bells';
  readonly tables: object;
  readonly subjects: never;
}

// Says something to a thread when a time comes, as reminders do.
export function buildBellsFeature(at: (moment: string) => Promise<void>) {
  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      threads: messages({}),
      due: timer<BellsScope>((tx, due) => ring(tx, due)),
    },
  });

  const ring = async (tx: WriteTx<BellsScope>, due: DueTime): Promise<void> => {
    const bell = BELL.parse(due.payload);

    await kit.uses.threads.deliver(tx.wired, bell.threadID, 'text', {
      key: due.key,
      value: { text: bell.words, files: [] },
      copies: [],
      wake: true,
    });

    await at('ringing');
  };

  return kit.feature({
    operations: {
      'bells.set': kit.operation({
        description: 'Says something to a thread later.',
        input: NEW,
        output: SET,
        impact: () => inside,
        describe: (input) => ({
          sentence: `Ring in ${String(input.inSeconds)} seconds: ${input.words}`,
          fields: [],
        }),
        apply: async (tx, input) => {
          const atMs = tx.nowMs + input.inSeconds * 1000;

          await kit.uses.due.at(tx.wired, {
            key: tx.action.id,
            dueAtMs: atMs,
            payload: { threadID: input.threadID, words: input.words },
          });

          return done({ atMs });
        },
      }),
    },
  });
}
