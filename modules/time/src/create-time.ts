import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { StoppedWait, Wait } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { TIMER_KINDS, TIMER_SUBJECT_TYPE } from './constants.ts';
import { buildPostponeTime } from './moves/build-postpone-time.ts';
import { buildSkipTime } from './moves/build-skip-time.ts';
import { buildTimeNow } from './now/build-time-now.ts';
import { TIME_MIGRATIONS } from './schema/time-migrations.ts';
import { readTimerRow } from './state/read-timer-row.ts';
import { TIMERS_PROJECTION } from './state/timers-projection.ts';
import { findTimeRefusal } from './triggers/find-time-refusal.ts';
import { pickCheckedSchedule } from './triggers/pick-checked-schedule.ts';
import { TIME_OFFERS, atMatch, came, repeatsMatch } from './triggers/time-offers.ts';
import type { CreateTimeOptions, TimeScope, TimeTables, TriggerName } from './types.ts';

// What each timer carries back when it comes due.
const DUE = z.object({ waitID: z.string(), name: z.enum(['at', 'repeats']) });

// A time heard later than this after it was due came late.
const LATE_MS = 60_000;

// Time as a source of triggers like any other: one timer for each wait, which fires the wait's
// trigger when it comes due. It also tells the time, and moves one time of a wait that repeats.
export function createTime(options: CreateTimeOptions) {
  const readFromMs = (nowMs: number) => options.readCarriedAfterMs?.() ?? nowMs;

  const kit = defineFeature<TimeTables>()({
    name: 'time',
    subjects: { timer: { shortIDPrefix: 'tim' } },
    migrations: TIME_MIGRATIONS,
    uses: {
      threads: threads.messages.use({ came }),
      due: timers.use<TimeScope>({ onDue: (tx, due) => writeDue(tx, due) }),
      triggers: threads.triggers.offer<TimeScope, typeof TIME_OFFERS>({
        offers: TIME_OFFERS,
        checkWait: async (tx, asked) =>
          findTimeRefusal(asked, {
            nowMs: readFromMs(tx.nowMs),
            zone: await options.readZone(tx.wired),
          }),
        onWaitSet: async (tx, wait) => {
          await writeTimerCleared(tx, wait);
          await (wait.on === 'time.at' ? writeAtArmed(tx, wait) : writeRepeatsArmed(tx, wait));
        },
        readNextAtMs: (tx, wait) => readNextAtMs(tx, wait),
        onWaitStopped: (tx, wait) => writeTimerCleared(tx, wait),
      }),
    },
  });

  // A timer's key never comes back once it fired, so each time a wait asks for has a key of its own.
  const writeAtArmed = async (tx: WriteTx<TimeScope>, wait: Wait): Promise<void> => {
    const at = atMatch.parse(wait.match).at;
    const timerKey = `${wait.waitID}/${String(at)}`;

    await kit.uses.due.at(tx.wired, {
      key: timerKey,
      dueAtMs: at,
      payload: { waitID: wait.waitID, name: 'at' },
    });

    await writeTimerArmed(tx, wait.waitID, 'at', timerKey);
  };

  // A new key for each schedule, since a repeat fires a local date and time once under one key, and
  // the schedule set now may name one that the schedule before it fired.
  const writeRepeatsArmed = async (tx: WriteTx<TimeScope>, wait: Wait): Promise<void> => {
    const fromMs = readFromMs(tx.nowMs);

    const checked = pickCheckedSchedule(repeatsMatch.parse(wait.match).schedule, {
      nowMs: fromMs,
      zone: await options.readZone(tx.wired),
    });

    invariant(checked.status === 'ok', 'a wait is kept only once its schedule was checked');

    const timerKey = `${wait.waitID}/${tx.newID()}`;

    await kit.uses.due.repeat(tx.wired, {
      key: timerKey,
      schedule: checked.schedule,
      payload: { waitID: wait.waitID, name: 'repeats' },
      afterMs: fromMs,
    });

    await writeTimerArmed(tx, wait.waitID, 'repeats', timerKey);
  };

  // One time is what its wait asks for, and a repeat has a next time of its own.
  const readNextAtMs = async (tx: ReadTx<TimeScope>, wait: Wait): Promise<number | null> => {
    const row = await readTimerRow(tx, wait.waitID);

    if (row === undefined) {
      return null;
    }

    if (wait.on === 'time.at') {
      return atMatch.parse(wait.match).at;
    }

    const [nextAtMs] = await kit.uses.due.readNext(tx.wired, row.timer_key, 1);

    return nextAtMs ?? null;
  };

  const writeTimerCleared = async (
    tx: WriteTx<TimeScope>,
    wait: Wait | StoppedWait,
  ): Promise<void> => {
    const row = await readTimerRow(tx, wait.waitID);

    if (row !== undefined) {
      await kit.uses.due.cancel(tx.wired, row.timer_key);

      await writeCleared(tx, wait.waitID);
    }
  };

  const writeDue = async (tx: WriteTx<TimeScope>, due: DueTime): Promise<void> => {
    const timer = DUE.parse(due.payload);
    const waitID = timer.waitID;
    const isLast = timer.name === 'at';

    // The one time is spent, so nothing is left to cancel when the wait stops.
    if (isLast) {
      await writeCleared(tx, waitID);
    }

    // It fires when it comes, however late, so a wait set since the time it was due hears it.
    await kit.uses.triggers.fire(tx.wired, timer.name, {
      atMs: tx.nowMs,
      isMatch: (_match, candidateID) => candidateID === waitID,
      isLast: () => isLast,
      message: {
        key: `${waitID}/${String(due.dueAtMs)}`,
        value: {
          dueAtMs: due.dueAtMs,
          isLate: tx.nowMs - due.dueAtMs > LATE_MS,
          missed: due.missed,
        },
        copies: [],
        dueAtMs: due.dueAtMs,
      },
    });
  };

  const moves = {
    due: kit.uses.due,
    mayStop: kit.uses.triggers.mayStop,
    readZone: options.readZone,
  };

  return kit.feature({
    operations: {
      'time.now': kit.operation(buildTimeNow<TimeScope>(options.readZone)),
      'time.skip': kit.operation(buildSkipTime(moves)),
      'time.postpone': kit.operation(buildPostponeTime(moves)),
    },
    projections: [kit.projection(TIMERS_PROJECTION)],
  });
}

async function writeTimerArmed(
  tx: WriteTx<TimeScope>,
  waitID: string,
  name: TriggerName,
  timerKey: string,
): Promise<void> {
  await tx.append({
    kind: TIMER_KINDS.armed,
    subject: { type: TIMER_SUBJECT_TYPE, id: waitID },
    clear: { name, timerKey },
  });
}

async function writeCleared(tx: WriteTx<TimeScope>, waitID: string): Promise<void> {
  await tx.append({
    kind: TIMER_KINDS.cleared,
    subject: { type: TIMER_SUBJECT_TYPE, id: waitID },
  });
}
