import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { InvalidInput, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE, WAIT_SUBJECT_TYPE } from '../../constants.ts';
import { typeKey } from '../../messages/type-key.ts';
import type { Recent, ThreadsScope } from '../../types.ts';
import type { KnownTriggers } from '../collect-triggers.ts';
import { pickEndTooNearAtMs } from '../pick-end-too-near-at-ms.ts';
import { pickExpiresAtMs } from '../pick-expires-at-ms.ts';
import { readThreadDraft } from '../read-thread-draft.ts';
import type { ThreadWait } from '../read-thread-draft.ts';
import { readWaitRefusal } from '../read-wait-refusal.ts';
import { readWhenWords } from '../read-when-words.ts';
import type { TriggerDeps } from '../types.ts';
import { writeWaitSet } from '../write-wait-set.ts';
import { CHANGES_WAITS } from './constants.ts';

const input = z.strictObject({
  when: field
    .trigger()
    .describe('What to wait for. It matches what fits every field of match that you give.'),
  note: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Why you set the trigger, for whoever it wakes, such as "Check whether the fares went up." They read it with the news.',
    ),
  threadID: field
    .id(THREAD_SUBJECT_TYPE)
    .exactOptional()
    .describe('The thread the trigger belongs to. Leave it out for the thread you are in.'),
  until: field
    .time()
    .exactOptional()
    .describe(
      'When the trigger ends, at least a minute from now. Leave it out for a trigger that lasts until you stop it or its thread ends.',
    ),
  windowMinutes: z
    .int()
    .min(1)
    .exactOptional()
    .describe(
      'The least time between two wakes, in minutes, such as 30, and no longer than the trigger lasts. The first match wakes the thread at once. What comes inside the window arrives when it passes. Leave it out for no window on a time, and for 15 minutes on anything else, or the time to until when that is shorter.',
    ),
});

const recentMatch = z.strictObject({ atMs: field.time(), text: field.outsideText() });

const output = z.strictObject({
  triggerID: field.id(WAIT_SUBJECT_TYPE),
  isNew: z.boolean(),
  recent: z.array(recentMatch),
});

const refusal = z.strictObject({ kind: z.literal('wait-refused'), sentence: z.string() });

type WaitInput = Omit<z.infer<typeof input>, 'threadID'> & {
  readonly threadID?: string;
  readonly agentID?: string;
};

export type WaitOperation = Operation<
  ThreadsScope,
  WaitInput,
  z.infer<typeof output>,
  z.infer<typeof refusal>
>;

const DESCRIPTION = [
  'Sets a trigger on a thread, which wakes it with a message each time something happens, and returns its triggerID.',
  'Use it when you need to hear of something later, such as a time that repeats or a reply you expect.',
  'When you no longer need it, end it with triggers_stop.',
  'Set the trigger before you do what brings the news, because it delivers nothing from before it; recent lists what it just missed, newest first.',
  'Asking for the same thing with the same note again changes the end and the window of the trigger that stands, and isNew is then false. To change what a trigger waits for or its note, stop it and set another.',
  'A trigger sends no notice to a phone.',
].join(' ');

// Sets a trigger on the thread that asks, or on another.
export function buildWait(deps: TriggerDeps): WaitOperation {
  return {
    description: DESCRIPTION,
    toolName: 'triggers_set',
    input:
      deps.targets === undefined
        ? input
        : input.extend({
            threadID: field
              .id(deps.targets.threadSubjectType)
              .exactOptional()
              .describe(
                'The thread the trigger belongs to. Leave it out for the thread you are in.',
              ),
            agentID: field
              .id(deps.targets.agentSubjectType)
              .exactOptional()
              .describe(
                'The only agent it wakes, who must be in that thread. Leave it out to wake every agent there.',
              ),
          }),
    output,
    refusal,
    content: ['when', 'note'],
    describeRefusal: (refused) => refused.sentence,
    check: async (request, tx) => {
      const read = await readThreadDraft(tx, deps, tx.action, toThreadWait(request));

      const refused = read.kind === 'refused' ? read : await readWaitRefusal(tx, deps, read.draft);

      return refused === null ? undefined : toInvalid(refused);
    },
    impact: () => CHANGES_WAITS,
    describe: async (request, tx) => {
      const zone = await deps.readZone(tx);
      const words = await readWhenWords(tx, deps, request.when, zone);

      return {
        sentence: 'Wait for something to happen',
        fields: [
          {
            label: 'Waits for',
            value: words ?? `${request.when.on} ${JSON.stringify(request.when.match)}`,
          },
          ...(request.note === undefined ? [] : [{ label: 'Note', value: request.note }]),
        ],
      };
    },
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

      const threadID = read.wordingThreadID;
      const recent: { atMs: number; text: string }[] = [];

      for (const one of set.recent) {
        const worded = await deps.wordRecent?.(tx.wired, one, threadID);

        recent.push({ atMs: one.atMs, text: worded ?? formatRecent(one) });
      }

      return done({ triggerID: toTriggerID(set.waitID), isNew: set.isNew, recent });
    },
  };
}

const MINUTE_MS = 60_000;

function toThreadWait(request: WaitInput): ThreadWait {
  return {
    when: request.when,
    threadID: request.threadID,
    agentID: request.agentID,
    note: request.note,
    untilMs: request.until,
    windowMs: request.windowMinutes === undefined ? undefined : request.windowMinutes * MINUTE_MS,
  };
}

const PATHS = {
  on: ['when', 'on'],
  match: ['when', 'match'],
  windowMs: ['windowMinutes'],
  untilMs: ['until'],
  threadID: ['threadID'],
  agentID: ['agentID'],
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
  const tooLateAtMs = pickExpiresAtMs(known, wait.when);
  const endTooNearAtMs = pickEndTooNearAtMs(wait);

  return tooLateAtMs === null || endTooNearAtMs === null
    ? (tooLateAtMs ?? endTooNearAtMs)
    : Math.min(tooLateAtMs, endTooNearAtMs);
}

// The words of the match's own message type, or its value for a type with no words.
function formatRecent(recent: Recent): string {
  const formatWords = recent[typeKey].formatWords;

  return formatWords === undefined ? JSON.stringify(recent.value) : formatWords(recent.value);
}

function toTriggerID(waitID: string): z.infer<typeof output>['triggerID'] {
  return output.shape.triggerID.parse(waitID);
}
