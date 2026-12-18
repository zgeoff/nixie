import { defineFeature } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { runner } from '@heynixie/threads';
import type { Message, Step } from '@heynixie/threads';
import { letterArrived } from './create-letters-feature.ts';
import { textArrived } from './create-texts-feature.ts';

export interface ReaderScope extends Scope {
  readonly name: 'reader';
  readonly tables: object;
  readonly subjects: 'reader.run';
}

export type ReaderStep = (
  threadID: string,
  heard: readonly string[],
  step: Step<ReaderScope>,
) => Promise<void>;

// Runs threads by reading: each step reports the messages it took, and does what the test asks.
export function createReaderFeature(onStep: ReaderStep) {
  const kit = defineFeature<object>()({
    name: 'reader',
    subjects: { run: { shortIDPrefix: 'r' } },
    migrations: [],
    uses: {
      work: runner<ReaderScope>({
        kind: 'reader',
        slots: 1,
        step: async (step) => {
          const unread = await step.unread();

          await step.commit((tx) => tx.take(unread));

          await onStep(
            step.thread.id,
            unread.map((message) => describe(message)),
            step,
          );
        },
      }),
    },
  });

  return { feature: kit.feature({ operations: {} }), work: kit.uses.work };
}

function describe(message: Message): string {
  if (message.value === null) {
    return 'forgotten';
  }

  if (letterArrived.is(message)) {
    return `letter from ${message.value?.sender ?? ''}: ${message.value?.subject ?? ''}`;
  }

  return textArrived.is(message) ? `text: ${message.value?.words ?? ''}` : message.type;
}
