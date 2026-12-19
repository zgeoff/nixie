import { defineFeature, done, field } from '@heynixie/kernel';
import type { ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import { messageType, messages, triggers } from '@heynixie/threads';
import type { Wait } from '@heynixie/threads';
import { parseTrigger, timer } from '@heynixie/timers';
import type { DueTime, RepeatSchedule } from '@heynixie/timers';
import { z } from 'zod';

interface TimeScope extends Scope {
  readonly name: 'time';
  readonly tables: object;
  readonly subjects: never;
}

// The schedule as the timers read it, which also says what is wrong with one.
const REPEAT = z.object({
  schedule: z
    .unknown()
    .meta({ type: 'object' })
    .describe(
      'A repeat, such as { "repeat": { "frequency": "daily", "at": ["09:00"] } }. frequency is minutely, hourly, daily, weekly, monthly or yearly.',
    )
    .superRefine((schedule, context) => {
      const parsed = parseTrigger({ schedule });

      if (parsed.kind === 'invalid') {
        context.addIssue({ code: 'custom', message: parsed.issue, input: schedule });
      }
    }),
});

const ONCE = z.object({ atMs: field.time().describe('When.') });
const WAIT = z.object({ waitID: field.id('threads.wait') });
const POSTPONE = WAIT.extend({ untilMs: field.time() });
const MOVED = z.object({ result: z.string() });

const came = messageType({
  value: z.object({ atMs: field.time(), missed: z.int() }),
  words: (shown) => `It is ${String(shown.atMs)}.`,
});

const CHANGES = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

interface TimeSourceOptions {
  // Runs inside the commit that fires, so a test can end the process there.
  readonly beforeCommit?: () => void;
}

// Time as a source like any other: a timer for each wait, under the wait's ID.
export function createTimeSource(options: TimeSourceOptions = {}) {
  const kit = defineFeature<object>()({
    name: 'time',
    subjects: {},
    migrations: [],
    uses: {
      threads: messages({ came }),
      due: timer<TimeScope>((tx, due) => fireDue(tx, due)),
      triggers: triggers<TimeScope>({
        offers: {
          repeats: {
            description: 'A time comes round, again and again.',
            match: REPEAT,
            whileRunning: 'skip',
          },
          once: { description: 'One time comes.', match: ONCE, whileRunning: 'count' },
        },
        waiting: async (tx, wait) => {
          if (wait.on === 'time.once') {
            await kit.uses.due.at(tx.wired, {
              key: wait.waitID,
              dueAtMs: ONCE.parse(wait.match).atMs,
              payload: { isOnce: true },
            });

            return;
          }

          await kit.uses.due.repeat(tx.wired, {
            key: wait.waitID,
            schedule: readSchedule(wait.match),
            payload: {},
          });
        },
        stopped: async (tx, wait) => {
          await kit.uses.due.cancel(tx.wired, wait.waitID);
        },
        describeWait: (tx, wait) => readNextWords(tx, wait),
      }),
    },
  });

  const fireDue = async (tx: WriteTx<TimeScope>, due: DueTime): Promise<void> => {
    const isOnce = due.payload['isOnce'] === true;
    const name = isOnce ? 'once' : 'repeats';

    const heard = await kit.uses.triggers.fire(tx.wired, name, {
      atMs: tx.nowMs,
      fits: (_match, waitID) => waitID === due.key,
      ...(isOnce ? { isLast: true } : {}),
    });

    for (const hearing of heard) {
      await kit.uses.threads.deliver(tx.wired, hearing.threadID, 'came', {
        key: `${due.key}/${String(due.dueAtMs)}`,
        value: { atMs: due.dueAtMs, missed: due.missed },
        copies: [],
        wake: hearing.wake,
      });
    }

    options.beforeCommit?.();
  };

  const readNextWords = async (tx: ReadTx<TimeScope>, wait: Wait): Promise<string> => {
    const [next] =
      wait.on === 'time.once'
        ? [ONCE.parse(wait.match).atMs]
        : await kit.uses.due.readNext(tx.wired, wait.waitID, 1);

    return next === undefined ? 'no time left' : `next at ${new Date(next).toISOString()}`;
  };

  return kit.feature({
    operations: {
      'time.skip': kit.operation({
        description: 'Skips the next time of something that waits for one.',
        input: WAIT,
        output: MOVED,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Skip a time', fields: [] }),
        apply: async (tx, input) => {
          const skipped = await kit.uses.due.skip(tx.wired, input.waitID);

          return done({ result: skipped.kind });
        },
      }),
      'time.postpone': kit.operation({
        description: 'Moves the next time of something that waits for one.',
        input: POSTPONE,
        output: MOVED,
        impact: () => CHANGES,
        describe: () => ({ sentence: 'Move a time', fields: [] }),
        apply: async (tx, input) => {
          const moved = await kit.uses.due.postpone(tx.wired, input.waitID, input.untilMs);

          return done({ result: moved.kind });
        },
      }),
    },
  });
}

function readSchedule(match: unknown): RepeatSchedule {
  const parsed = parseTrigger(REPEAT.parse(match));

  if (parsed.kind === 'invalid' || !('schedule' in parsed.input)) {
    throw new Error('a stored schedule no longer reads');
  }

  return parsed.input.schedule;
}
