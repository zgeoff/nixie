import type { Clock, HealthCheck, Log, PartReport } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { DEFAULT_EVERY_MS } from './constants.ts';
import type { PartCheck } from './types.ts';

interface CheckRound {
  // Aborts when nixie begins to stop, which no part failed for.
  readonly closing: AbortSignal;
  readonly log: Log;
}

export interface WatchedPart extends Pick<HealthCheck, 'part' | 'weight'> {
  readonly dueAtMs: () => number;

  // Runs the check, or cuts it off, then keeps its answer and logs a change. Never rejects.
  readonly check: (round: CheckRound) => Promise<void>;

  // The last answer, from memory.
  readonly read: () => PartReport;
}

const CHECK_TIMEOUT_MS = 2000;
const STALE_AFTER_INTERVALS = 3;

// How soon a part whose first look has not ended is checked again.
const FIRST_LOOK_EVERY_MS = 1000;

interface PartState {
  dueAtMs: number;
  answer: { readonly report: PartReport; readonly atMs: number } | null;

  // The reason of the last line that said the part broke, until one says it is ready again.
  loggedReason: string | null;

  // Whether a check still runs, also after it was cut off.
  isChecking: boolean;
}

// One part with its check: when it is due, its last answer, and what the log says of it.
export function createWatchedPart(given: PartCheck, clock: Clock): WatchedPart {
  const everyMs = given.everyMs ?? DEFAULT_EVERY_MS;

  const state: PartState = {
    dueAtMs: Number.NEGATIVE_INFINITY,
    answer: null,
    loggedReason: null,
    isChecking: false,
  };

  // An error's message can quote a page or an address, so the reason holds its class alone.
  const runCheck = async (signal: AbortSignal): Promise<PartReport> => {
    state.isChecking = true;

    try {
      return await given.check(signal);
    } catch (error) {
      return { isReady: false, reason: `the check failed: ${toErrorFields(error).error}` };
    } finally {
      state.isChecking = false;
    }
  };

  const runCheckInTime = async (closing: AbortSignal): Promise<PartReport> => {
    const cut = new AbortController();
    const timer = new AbortController();

    const report = await Promise.race([
      runCheck(AbortSignal.any([cut.signal, closing])),
      clock.sleep(CHECK_TIMEOUT_MS, AbortSignal.any([timer.signal, closing])).then(() => null),
    ]);

    timer.abort();

    if (report !== null) {
      return report;
    }

    cut.abort();

    return {
      isReady: false,
      reason: `the check took longer than ${String(CHECK_TIMEOUT_MS)} ms`,
    };
  };

  const logChange = (report: PartReport, log: Log): void => {
    const reason = report.isReady ? null : report.reason;

    if (reason === state.loggedReason) {
      return;
    }

    state.loggedReason = reason;

    if (reason === null) {
      log('health.part_ready', { part: given.part });
    } else {
      log('health.part_unready', { part: given.part, reason }, 'warn');
    }
  };

  return {
    part: given.part,
    weight: given.weight,
    dueAtMs: () => state.dueAtMs,
    check: async (round) => {
      const startedAtMs = clock.now();

      state.dueAtMs = startedAtMs + everyMs;

      // The last check was cut off and still runs, so what it said stands.
      if (state.isChecking && state.answer !== null) {
        state.answer = { report: state.answer.report, atMs: startedAtMs };

        return;
      }

      // Asked before the check, so a look that ends during it can't pass for what the check read.
      const hasLooked = given.hasLooked?.() ?? true;

      const report = await runCheckInTime(round.closing);

      if (round.closing.aborted) {
        return;
      }

      if (!hasLooked) {
        state.dueAtMs = startedAtMs + Math.min(FIRST_LOOK_EVERY_MS, everyMs);

        if (report.isReady) {
          return;
        }
      }

      state.answer = { report, atMs: clock.now() };

      logChange(report, round.log);
    },
    read: () => {
      if (state.answer === null) {
        return { isReady: false, reason: 'the part is not checked yet' };
      }

      return clock.now() - state.answer.atMs > STALE_AFTER_INTERVALS * everyMs
        ? { isReady: false, reason: 'the last check of the part is too old' }
        : state.answer.report;
    },
  };
}
