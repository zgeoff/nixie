import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { EventID, ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import type { Message, StepTx } from '@heynixie/threads';
import { text, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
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

interface PlantedBed {
  readonly subject: SubjectRef;
  readonly eventID: EventID;
}

const NOTHING = z.strictObject({});
const LABEL = z.object({ words: z.string() });

// A refusal that quotes the label of the bed that is in the way.
const PLANTED = z.object({ bedID: field.id('garden.bed'), words: z.string() });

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
      agent: { shortIDPrefix: 'gag', forget: 'plain' },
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

  // The label of each bed that the test planted, the newest last.
  const planted: PlantedBed[] = [];

  const readNewest = async (tx: Pick<ReadTx<GardenScope>, 'readPayload'>) => {
    const newest = planted.at(-1);

    invariant(newest !== undefined, 'the test planted a bed');

    const label = await tx.readPayload(newest.eventID);

    invariant(label.kind === 'present', 'the label can still be read');

    return { bedID: newest.subject.id, words: LABEL.parse(label.payload).words };
  };

  // Gives the words of the newest bed's label.
  const look = kit.operation({
    description: 'look at a bed.',
    input: NOTHING,
    output: z.string(),
    impact: () => ({ ...CHANGE, changesData: false }),
    describe: () => ({ sentence: 'look at a bed', fields: [] }),
    apply: async (tx) => {
      const newest = await readNewest(tx);

      return done(newest.words);
    },
  });

  const buildSow = (refusesIn: 'check' | 'apply') =>
    kit.operation({
      description: 'sow a bed.',
      input: NOTHING,
      output: z.string(),
      refusal: PLANTED,
      ...(refusesIn === 'check'
        ? {
            check: async (_given, tx) => {
              const newest = await readNewest(tx);

              return refuse(newest);
            },
          }
        : {}),
      impact: () => CHANGE,
      describe: () => ({ sentence: 'sow a bed', fields: [] }),
      apply: async (tx) => {
        const newest = await readNewest(tx);

        return refuse(newest);
      },
    });

  const feature = kit.feature({
    projections: [beds],
    operations: {
      'garden.dig': buildDig('dig'),
      'garden.hoe': buildDig('hoe'),
      'garden.look': look,
      'garden.sow': buildSow('check'),
      'garden.graft': buildSow('apply'),
    },
  });

  return {
    feature,
    work,
    messages: kit.uses.messages,
    told,
    plant: async (tx: WriteTx<GardenScope>, words: string) => {
      const subject = tx.newSubject('garden.bed');

      const event = await tx.append({
        kind: 'garden.bed-dug',
        subject,
        payload: { words },
      });

      planted.push({ subject, eventID: event.eventID });

      return subject;
    },
  };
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
