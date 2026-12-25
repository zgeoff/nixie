import { defineFeature, done } from '@heynixie/kernel';
import type { Message, StepTx } from '@heynixie/threads';
import { text, threads } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_MESSAGE_TYPES } from '../messages/call-message-types.ts';

interface GardenScope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: 'garden.bed' | 'garden.session';
}

interface HeardByThread {
  readonly threadID: string;
  readonly words: string;
  readonly isWaking: boolean;
}

const NOTHING = z.strictObject({});

const CHANGE = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// The conversation and one task as plain threads that note what they are told, beside a garden whose
// tools a call can use.
export function buildTestGarden() {
  const told: HeardByThread[] = [];

  const work = threads.runners.use<GardenScope>({
    slots: 2,
    runStep: async (step) => {
      const messages = await step.unread();

      await step.commit((tx: StepTx<GardenScope>) => tx.take(messages));

      for (const message of messages) {
        told.push({
          threadID: step.thread.id,
          words: formatTold(message),
          isWaking: message.wakesAtMs !== null,
        });
      }
    },
  });

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      session: { shortIDPrefix: 'gse', forget: 'plain' },
    },
    migrations: [],
    uses: { work, messages: threads.messages.use({}) },
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-dug'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const buildDig = (name: string) =>
    kit.operation({
      description: `${name} a bed.`,
      input: NOTHING,
      output: z.string(),
      impact: () => CHANGE,
      describe: () => ({ sentence: `${name} a bed`, fields: [] }),
      apply: async (tx) => {
        await tx.append({ kind: 'garden.bed-dug', subject: tx.newSubject('garden.bed') });

        return done(`${name} done`);
      },
    });

  const feature = kit.feature({
    projections: [beds],
    operations: { 'garden.dig': buildDig('dig'), 'garden.hoe': buildDig('hoe') },
  });

  return { feature, work, messages: kit.uses.messages, told };
}

function formatTold(message: Message): string {
  if (CALL_MESSAGE_TYPES.news.is(message) && message.value !== null) {
    return CALL_MESSAGE_TYPES.news.formatWords?.(message.value) ?? '';
  }

  if (CALL_MESSAGE_TYPES.report.is(message) && message.value !== null) {
    return CALL_MESSAGE_TYPES.report.formatWords?.(message.value) ?? '';
  }

  return text.is(message) ? (message.value?.text ?? '') : message.type;
}
