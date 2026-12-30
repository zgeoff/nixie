import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { NewlySetWait, StoppedWait, Wait } from '@heynixie/threads';
import { formatTiming, timers } from '@heynixie/timers';
import type { DueResult, DueTime } from '@heynixie/timers';
import { TIMER_KINDS, TIMER_SUBJECT_TYPE } from './constants.ts';
import { buildPostponeTime } from './moves/build-postpone-time.ts';
import { buildSkipTime } from './moves/build-skip-time.ts';
import { buildTimeNow } from './now/build-time-now.ts';
import { TIME_MIGRATIONS } from './schema/time-migrations.ts';
import { readTimerRow } from './state/read-timer-row.ts';
import { readWaitTimerKey } from './state/read-wait-timer-key.ts';
import { TIMERS_PROJECTION } from './state/timers-projection.ts';
import { findTimeRefusal } from './triggers/find-time-refusal.ts';
import { parseDuePayload } from './triggers/parse-due-payload.ts';
import { TIME_OFFERS, atMatch, came, repeatsMatch } from './triggers/time-offers.ts';
import type {
  CreateTimeOptions,
  PassedTimesQuery,
  PassedWaitTime,
  TimeScope,
  TimeTables,
} from './types.ts';

// A time heard later than this after it was due came late.
const LATE_MS = 60_000;

// Time as a source of triggers like any other: one timer for each wait, which fires the wait's
// trigger when it comes due. It also tells the time, and moves one time of a wait that repeats.
export function createTime(options: CreateTimeOptions) {
  const kit = defineFeature<TimeTables>()({
    name: 'time',
    subjects: { timer: { shortIDPrefix: 'tim', forget: 'never' } },
    migrations: TIME_MIGRATIONS,
    uses: {
      threads: threads.messages.use({ came }),
      due: timers.use<TimeScope>({ onDue: (tx, due) => writeDue(tx, due) }),
      triggers: threads.triggers.offer<TimeScope, typeof TIME_OFFERS>({
        offers: TIME_OFFERS,
        checkWait: async (tx, asked) =>
          findTimeRefusal(asked, {
            nowMs: tx.nowMs,
            zone: await options.readZone(tx.wired),
          }),
        pickExpiresAtMs: (asked) => (asked.name === 'at' ? asked.match.at : null),
        readMatchWords: (_tx, asked, zone) => Promise.resolve(formatTiming(asked.match, zone)),
        onWaitSet: (tx, wait) =>
          wait.on === 'time.at' ? writeAtArmed(tx, wait) : writeRepeatsArmed(tx, wait),
        readNextAtMs: (tx, wait) => readNextAtMs(tx, wait),
        onWaitStopped: (tx, wait) => writeTimerCleared(tx, wait),
      }),
    },
  });

  // A timer's key never comes back once it fired, so each time a wait asks for has a key of its own.
  const writeAtArmed = async (tx: WriteTx<TimeScope>, wait: NewlySetWait): Promise<void> => {
    const at = atMatch.parse(wait.match).at;
    const timerKey = `${wait.waitID}/${String(at)}`;

    const row = await readTimerRow(tx, wait.waitID);

    await writeTimerArmed(tx, wait, timerKey, row);

    await kit.uses.due.at(tx.wired, {
      key: timerKey,
      dueAtMs: at,
      payload: { waitID: wait.waitID, name: 'at' },
      subjects: wait.subjects,
    });
  };

  // The schedule goes to the timers as it was asked for, so they can tell a start date they filled in
  // from another one.
  const writeRepeatsArmed = async (tx: WriteTx<TimeScope>, wait: NewlySetWait): Promise<void> => {
    const schedule = repeatsMatch.parse(wait.match).schedule;

    const row = await readTimerRow(tx, wait.waitID);

    const same =
      row === undefined
        ? false
        : await kit.uses.due.isSameSchedule(tx.wired, row.timer_key, schedule);

    const timerKey = row !== undefined && same ? row.timer_key : `${wait.waitID}/${tx.newID()}`;

    await writeTimerArmed(tx, wait, timerKey, row);

    await kit.uses.due.repeat(tx.wired, {
      key: timerKey,
      schedule,
      payload: { waitID: wait.waitID, name: 'repeats' },
      subjects: wait.subjects,
    });
  };

  // Names the wait's timer, and cancels the one it had. The same timer set again stays.
  const writeTimerArmed = async (
    tx: WriteTx<TimeScope>,
    wait: NewlySetWait,
    timerKey: string,
    row: TimeTables['time_timers'] | undefined,
  ): Promise<void> => {
    if (row?.timer_key === timerKey) {
      return;
    }

    if (row !== undefined) {
      await kit.uses.due.cancel(tx.wired, row.timer_key);
      await tx.withdrawQuestions({ type: TIMER_SUBJECT_TYPE, id: wait.waitID });
    }

    await tx.append({
      kind: TIMER_KINDS.armed,
      subject: { type: TIMER_SUBJECT_TYPE, id: wait.waitID },
      clear: { name: wait.on === 'time.at' ? 'at' : 'repeats', timerKey },
    });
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

  const writeDue = async (tx: WriteTx<TimeScope>, due: DueTime): Promise<DueResult> => {
    const timer = parseDuePayload(due.payload);
    const waitID = timer.waitID;
    const isLast = timer.name === 'at';

    // The one time is spent, so nothing is left to cancel when the wait stops.
    if (isLast) {
      await writeCleared(tx, waitID);
    }

    // A wait can be overdue when the host starts. Count from the due time so a late
    // wake still reaches a wait that was open then.
    const fired = await kit.uses.triggers.fire(tx.wired, timer.name, {
      atMs: tx.nowMs,
      fromMs: due.dueAtMs,
      isMatch: (_match, candidateID) => candidateID === waitID,
      isLast: () => isLast,
      message: {
        key: `${waitID}/${String(due.dueAtMs)}`,
        value: {
          dueAtMs: due.dueAtMs,
          isLate: tx.nowMs - due.dueAtMs > LATE_MS,
          missed: due.missed,
        },
        dueAtMs: due.dueAtMs,
      },
    });

    if (fired.kind === 'busy') {
      return { kind: 'wait' };
    }

    await tx.withdrawQuestions({ type: TIMER_SUBJECT_TYPE, id: waitID });

    return { kind: 'done' };
  };

  const moves = {
    due: kit.uses.due,
    mayStop: kit.uses.triggers.mayStop,
    readZone: options.readZone,
  };

  const feature = kit.feature({
    about: 'read the time, and skip or move one time of a trigger that repeats.',
    operations: {
      'time.now': kit.operation(buildTimeNow(options)),
      'time.skip': kit.operation(buildSkipTime(moves)),
      'time.postpone': kit.operation(buildPostponeTime(moves)),
    },
    projections: [kit.projection(TIMERS_PROJECTION)],
  });

  // The times of one wait that came late or passed, the newest first, 200 at most, for the feature whose
  // thread waits.
  const readPassed = kit.readPort(
    async (tx, query: PassedTimesQuery): Promise<readonly PassedWaitTime[]> => {
      const passed = await kit.uses.due.readPassed(tx.wired, {
        sinceMs: query.sinceMs,
        keyPrefix: `${query.waitID}/`,
      });

      return passed.map((time) => ({
        dueAtMs: time.dueAtMs,
        cameAtMs: time.cameAtMs,
        missed: time.missed,
        reason: time.reason,
      }));
    },
  );

  return {
    feature,
    readPassed,
    readUpgradeTiming: kit.readPort(async (tx, waitID: string) => {
      const timerKey = await readWaitTimerKey(tx, waitID);

      if (timerKey === null) {
        return null;
      }

      const timing = await kit.uses.due.readUpgradeTiming(tx.wired, timerKey);

      return timing === null ? null : { previousKey: `time/${timerKey}`, timing };
    }),
    retireUpgradeTimer: kit.port(async (tx, waitID: string) => {
      const row = await readTimerRow(tx, waitID);

      if (row !== undefined) {
        await kit.uses.due.cancel(tx.wired, row.timer_key);

        await writeCleared(tx, waitID);
      }
    }),
  };
}

async function writeCleared(tx: WriteTx<TimeScope>, waitID: string): Promise<void> {
  await tx.append({
    kind: TIMER_KINDS.cleared,
    subject: { type: TIMER_SUBJECT_TYPE, id: waitID },
  });
}
