import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { InvalidInput, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE, WAIT_SUBJECT_TYPE } from '../../constants.ts';
import type { Recent, ThreadsScope } from '../../types.ts';
import type { KnownTriggers } from '../collect-triggers.ts';
import { pickEndTooNearAtMs } from '../pick-end-too-near-at-ms.ts';
import { pickTooLateAtMs } from '../pick-too-late-at-ms.ts';
import { readThreadDraft } from '../read-thread-draft.ts';
import type { ThreadWait } from '../read-thread-draft.ts';
import { readWaitRefusal } from '../read-wait-refusal.ts';
import type { TriggerDeps } from '../types.ts';
import { writeWaitSet } from '../write-wait-set.ts';
import { CHANGES_WAITS } from './constants.ts';

const input = z.strictObject({
  when: field
    .trigger()
    .describe('What to wait for. It matches what fits every field of match that you give.'),
  thread: field
    .id(THREAD_SUBJECT_TYPE)
    .exactOptional()
    .describe('The open thread to wake, by its ID. Leave it out to wake your own.'),
  until: field
    .time()
    .exactOptional()
    .describe(
      'When the wait ends, at least a minute from now. Leave it out for a wait that lasts until you stop it or its thread ends.',
    ),
  windowMinutes: z
    .int()
    .min(1)
    .exactOptional()
    .describe(
      'The least time between two wakes, in minutes and no longer than the wait, such as 30. News inside it still arrives, and wakes the thread once it passes. Leave it out for the usual 15 minutes, or the time to until when that is shorter.',
    ),
});

const recentMatch = z.strictObject({ atMs: field.time(), text: field.outsideText() });

const output = z.strictObject({
  waitID: field.id(WAIT_SUBJECT_TYPE),
  isNew: z.boolean(),
  recent: z.array(recentMatch),
});

const refusal = z.strictObject({ kind: z.literal('wait-refused'), sentence: z.string() });

type WaitInput = z.infer<typeof input>;

export type WaitOperation = Operation<
  ThreadsScope,
  WaitInput,
  z.infer<typeof output>,
  z.infer<typeof refusal>
>;

const DESCRIPTION = [
  'Waits for something to happen, wakes a thread with a message each time it does, and returns the waitID.',
  'Use it when you need to hear of something later, such as before you give your address to a site that mails a code, or while you expect a reply.',
  'To start separate work each time instead, use a tool that starts work and takes a when.',
  'The first match wakes the thread at once.',
  'A wait never delivers what came before it, so recent lists what it just missed, newest first.',
  'Asking for the same thing again changes the end and the window of the wait that stands, and isNew is false.',
  'To see every wait, use threads_list_waits; to end one, use threads_stop_wait.',
].join(' ');

// Sets a wait for the thread that asks, or for another open one.
export function buildWait(deps: TriggerDeps): WaitOperation {
  return {
    description: DESCRIPTION,
    input,
    output,
    refusal,
    content: ['when'],
    describeRefusal: (refused) => refused.sentence,
    check: async (request, tx) => {
      const read = await readThreadDraft(tx, deps, tx.action, toThreadWait(request));

      const refused = read.kind === 'refused' ? read : await readWaitRefusal(tx, deps, read.draft);

      return refused === null ? undefined : toInvalid(refused);
    },
    impact: () => CHANGES_WAITS,
    describe: (request) => ({
      sentence: 'Wait for something to happen',
      fields: [
        {
          label: 'Waits for',
          value: `${request.when.on} ${JSON.stringify(request.when.match)}`,
        },
      ],
    }),
    expiresAtMs: (request) => pickWaitExpiry(deps.getKnown(), toThreadWait(request)),
    apply: async (tx, request) => {
      const read = await readThreadDraft(tx, deps, tx.action, toThreadWait(request));

      // Something changed while a card waited for the user, such as the thread, which ended.
      if (read.kind === 'refused') {
        return refuse({ kind: 'wait-refused', sentence: read.reason } as const);
      }

      const set = await writeWaitSet(tx, deps, read.draft);

      if (set.kind === 'refused') {
        return refuse({ kind: 'wait-refused', sentence: set.reason } as const);
      }

      const threadID = read.threadID;
      const recent: { atMs: number; text: string }[] = [];

      for (const one of set.recent) {
        const text = await (deps.wordRecent === undefined
          ? formatRecent(deps, request.when.on, one)
          : deps.wordRecent(tx.wired, one, threadID));

        recent.push({ atMs: one.atMs, text });
      }

      return done({ waitID: toWaitID(set.waitID), isNew: set.isNew, recent });
    },
  };
}

const MINUTE_MS = 60_000;

function toThreadWait(request: WaitInput): ThreadWait {
  return {
    when: request.when,
    threadID: request.thread,
    untilMs: request.until,
    windowMs: request.windowMinutes === undefined ? undefined : request.windowMinutes * MINUTE_MS,
  };
}

const PATHS = {
  on: ['when', 'on'],
  match: ['when', 'match'],
  windowMs: ['windowMinutes'],
  untilMs: ['until'],
  thread: ['thread'],
} as const;

interface RefusedField {
  readonly path: keyof typeof PATHS;
  readonly reason: string;
}

function toInvalid(refused: RefusedField): InvalidInput {
  return invalid(PATHS[refused.path], refused.reason);
}

// When the wait can no longer be set, because its time has come or its end is too near, or null.
function pickWaitExpiry(known: KnownTriggers, wait: ThreadWait): number | null {
  const tooLateAtMs = pickTooLateAtMs(known, wait.when);
  const endTooNearAtMs = pickEndTooNearAtMs(wait);

  return tooLateAtMs === null || endTooNearAtMs === null
    ? (tooLateAtMs ?? endTooNearAtMs)
    : Math.min(tooLateAtMs, endTooNearAtMs);
}

// The words of the match's own message type, or its value for a type with no words.
function formatRecent(deps: Pick<TriggerDeps, 'getKnown'>, on: string, recent: Recent): string {
  const formatWords = deps.getKnown().offers.get(on)?.trigger.message.formatWords;

  return formatWords === undefined ? JSON.stringify(recent.value) : formatWords(recent.value);
}

function toWaitID(waitID: string): z.infer<typeof output>['waitID'] {
  return output.shape.waitID.parse(waitID);
}
