import type { Clock, HealthCheck, Log, PartReport, ReadWired } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { DEFAULT_EVERY_MS } from './constants.ts';
import type { CheckOutcome } from './issues/types.ts';
import type { HealthReport, PartCheck } from './types.ts';

interface CheckRound {
  // Aborts when nixie begins to stop, which no part failed for.
  readonly closing: AbortSignal;
  readonly log: Log;
  readonly read: ReadWired;

  // The workers whose failure another part reports now.
  readonly explained: ReadonlySet<string>;
}

type PartLine = HealthReport['parts'][number];

export interface WatchedPart extends Pick<HealthCheck, 'part' | 'weight'> {
  readonly explains: readonly string[];
  readonly reportsWorkers: boolean;
  readonly dueAtMs: () => number;

  // Runs the check, or cuts it off, then keeps its answer and logs a change. It gives what the run
  // says of the part's issues, or null when nixie is stopping. Never rejects.
  readonly check: (round: CheckRound) => Promise<CheckOutcome | null>;

  // The last answer, from memory.
  readonly read: () => PartLine;
}

const CHECK_TIMEOUT_MS = 2000;
const STALE_AFTER_INTERVALS = 3;

// How soon a part whose first look has not ended is checked again.
const FIRST_LOOK_EVERY_MS = 1000;

// A check that ended, or why it didn't.
type Answer =
  | { readonly kind: 'ended'; readonly report: PartReport }
  | { readonly kind: 'failed'; readonly reason: string };

interface PartState {
  dueAtMs: number;
  answer: { readonly answer: Answer; readonly atMs: number } | null;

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
  const runCheck = async (signal: AbortSignal, read: ReadWired): Promise<Answer> => {
    state.isChecking = true;

    try {
      return { kind: 'ended', report: await given.check(signal, read) };
    } catch (error) {
      return { kind: 'failed', reason: `the check failed: ${toErrorFields(error).error}` };
    } finally {
      state.isChecking = false;
    }
  };

  const runCheckInTime = async (round: CheckRound): Promise<Answer> => {
    const cut = new AbortController();
    const timer = new AbortController();

    const answer = await Promise.race([
      runCheck(AbortSignal.any([cut.signal, round.closing]), round.read),
      clock
        .sleep(CHECK_TIMEOUT_MS, AbortSignal.any([timer.signal, round.closing]))
        .then(() => null),
    ]);

    timer.abort();

    if (answer !== null) {
      return answer;
    }

    cut.abort();

    return {
      kind: 'failed',
      reason: `the check took longer than ${String(CHECK_TIMEOUT_MS)} ms`,
    };
  };

  const logChange = (line: PartLine, log: Log): void => {
    const reason = line.isReady ? null : line.reason;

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
    explains: given.explains ?? [],
    reportsWorkers: given.reportsWorkers === true,
    dueAtMs: () => state.dueAtMs,
    check: async (round) => {
      const startedAtMs = clock.now();

      state.dueAtMs = startedAtMs + everyMs;

      // The last check was cut off and still runs, so what it said stands.
      if (state.isChecking && state.answer !== null) {
        state.answer = { answer: state.answer.answer, atMs: startedAtMs };

        return toOutcome(state.answer.answer, false);
      }

      // Asked before the check, so a look that ends during it can't pass for what the check read.
      const hasLooked = given.hasLooked?.() ?? true;

      const run = await runCheckInTime(round);

      if (round.closing.aborted) {
        return null;
      }

      const answer = given.reportsWorkers === true ? dropExplained(run, round.explained) : run;

      if (!hasLooked) {
        state.dueAtMs = startedAtMs + Math.min(FIRST_LOOK_EVERY_MS, everyMs);

        // The part stays not checked yet, but this run reports nothing, as a wait to open must hear.
        if (answer.kind === 'ended' && answer.report.isReady) {
          return toOutcome(answer, false);
        }
      }

      state.answer = { answer, atMs: clock.now() };

      logChange(toLine(given.part, answer), round.log);

      return toOutcome(answer, hasLooked);
    },
    read: () => {
      if (state.answer === null) {
        return { part: given.part, isReady: false, reason: 'the part is not checked yet' };
      }

      return clock.now() - state.answer.atMs > STALE_AFTER_INTERVALS * everyMs
        ? { part: given.part, isReady: false, reason: 'the last check of the part is too old' }
        : toLine(given.part, state.answer.answer);
    },
  };
}

function toOutcome(answer: Answer, canClose: boolean): CheckOutcome {
  if (answer.kind === 'failed') {
    return { kind: 'failed' };
  }

  return { kind: 'reported', issues: answer.report.isReady ? [] : answer.report.issues, canClose };
}

// Another part tells of these workers, so the part that reports every worker leaves them out.
function dropExplained(answer: Answer, explained: ReadonlySet<string>): Answer {
  if (answer.kind === 'failed' || answer.report.isReady) {
    return answer;
  }

  const [first, ...rest] = answer.report.issues.filter((issue) => !explained.has(issue.key));

  return {
    kind: 'ended',
    report: first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] },
  };
}

function toLine(part: string, answer: Answer): PartLine {
  if (answer.kind === 'failed') {
    return { part, isReady: false, reason: answer.reason };
  }

  return answer.report.isReady
    ? { part, ...answer.report }
    : { part, isReady: false, reason: answer.report.issues.map((issue) => issue.text).join(' ') };
}
