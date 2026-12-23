import { nameLog, toErrorFields } from '@heynixie/logger';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { describeError } from '../../act/describe-error.ts';
import { PolicyFaultError } from '../../act/policy-fault-error.ts';
import { readRuledContacts } from '../../act/read-ruled-contacts.ts';
import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID, AnyOperation, ProbeResult } from '../../types.ts';
import type { Waker } from '../../wake/create-waker.ts';
import { buildSendKey } from '../build-send-key.ts';
import { failedWorkBackoffMs, idleSleepMs } from '../constants.ts';
import { collectEndedWaits } from '../decide/collect-ended-waits.ts';
import { collectStarts } from '../decide/collect-starts.ts';
import type { LaneUse } from '../decide/collect-starts.ts';
import { pickNextTryAt } from '../decide/pick-next-try-at.ts';
import { isSendAway } from '../is-send-away.ts';
import { resolveLane } from '../resolve-lane.ts';
import { resolveStartBefore } from '../resolve-start-before.ts';
import { SendFaultError } from '../send-fault-error.ts';
import { readSendIntent } from '../steps/read-send-intent.ts';
import { readSendRow } from '../steps/read-send-row.ts';
import { writeAttemptResult } from '../steps/write-attempt-result.ts';
import { writeClaim } from '../steps/write-claim.ts';
import { writeDestinationCheck } from '../steps/write-destination-check.ts';
import { writeOperationGone } from '../steps/write-operation-gone.ts';
import { writeProbeResult } from '../steps/write-probe-result.ts';
import type { Probed } from '../steps/write-probe-result.ts';
import { writeSendLost } from '../steps/write-send-lost.ts';
import { writeTooLate } from '../steps/write-too-late.ts';
import type { AttemptResult, SendRow, SendsDeps } from '../types.ts';
import { readOpenRows } from './read-open-rows.ts';
import { runSendAttempt } from './run-send-attempt.ts';
import { runSendProbe } from './run-send-probe.ts';
import { runWithinLimit } from './run-within-limit.ts';

export interface SendWorker {
  readonly start: () => void;

  // Claims no more sends, and resolves once each attempt and probe under way is recorded.
  readonly close: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

// The name its failures show under, beside the workers' names.
const SEND_WORKER = 'kernel.sends';

type Send = NonNullable<AnyOperation['send']>;

interface RunningSend {
  // The lane it holds a place in, or null for a record that takes none.
  readonly lane: LaneUse | null;
  readonly done: Promise<void>;
}

interface StartLimit {
  // What it was worked out from.
  readonly stamp: string;
  readonly atMs: number | null;
}

interface OpenSend {
  readonly row: SendRow;
  readonly isFree: boolean;
  readonly lane: LaneUse;
  readonly startBeforeMs: number | null;
}

class ClosedClaimError extends Error {
  override readonly name = 'ClosedClaimError';
}

// Runs each due send: a claim transaction, the attempt outside any transaction, then an outcome
// transaction. A probe runs the same way for an unknown send whose probe time has come.
export function createSendWorker(deps: SendsDeps, waker: Waker): SendWorker {
  const running = new Map<string, RunningSend>();
  const backoffUntilMs = new Map<string, number>();

  // The lane of each open send, and the time after which it may not start. Its intent never changes,
  // so each is worked out once, and again after an attempt or an answer for a time.
  const lanes = new Map<string, LaneUse>();
  const startLimits = new Map<string, StartLimit>();

  // How often in a row the policy, or the send's own code, broke on each send. A restart forgets it,
  // and asks again at once.
  const policyFaults = new Map<string, number>();

  // Each send nixie could not work on, and the round when it could not read them. One failure of
  // the worker stands for them all, so it clears only once none is left.
  const brokenWork = new Set<string>();
  const closing = new AbortController();
  const stopping = new AbortController();

  const signal = AbortSignal.any([deps.context.signal, stopping.signal]);
  let loop: Promise<void> | null = null;

  const recordBroken = async (work: string, error: unknown): Promise<void> => {
    // A stop cuts work off, which is no failure of it.
    if (signal.aborted) {
      return;
    }

    brokenWork.add(work);

    await deps.context.failures.recordFailure({
      worker: SEND_WORKER,
      reason: describeError(error),
      error: toErrorFields(error),
    });
  };

  const clearBroken = (work: string): void => {
    if (brokenWork.delete(work) && brokenWork.size === 0) {
      deps.context.failures.clearWorker(SEND_WORKER);
    }
  };

  const recordWaiting = async (row: SendRow, fault: Error): Promise<void> => {
    if (signal.aborted) {
      return;
    }

    await deps.context.failures.recordFailure({
      worker: SEND_WORKER,
      reason: fault.message,
      error: toErrorFields(fault),
      send: { actionID: toTagged<ActionID>(row.action_id), operation: row.operation },
    });
  };

  const runAttempt = async (row: SendRow): Promise<void> => {
    const sendID = row.send_id;

    const claim = await withWriteSkippingWait(deps, async (ktx, marks) => {
      if (closing.signal.aborted) {
        return 'unchecked';
      }

      const claimed = await writeClaim(ktx, deps, marks, sendID);

      // The rules can take seconds, and the throw leaves the send queued as it was.
      if (closing.signal.aborted && claimed !== null && claimed !== 'unchecked') {
        throw new ClosedClaimError();
      }

      return claimed;
    });

    // Nothing asked the rules about it, so a send that waits for them still does.
    if (claim === 'unchecked') {
      return;
    }

    // The rules were checked, so the send no longer waits for them, however long its attempt takes.
    deps.context.failures.clearSend(toTagged<ActionID>(row.action_id));

    if (claim === null) {
      return;
    }

    const result = await runWithinLimit<AttemptResult<unknown>>(
      deps,
      {
        feature: claim.feature,
        limitMs: claim.send.timeLimitMs,
        signal,
        late: { kind: 'unknown', reason: 'it took longer than its time limit' },
      },
      (access) =>
        runSendAttempt(claim.send, claim.intent, {
          action: claim.origin,
          key: claim.key,
          attempt: claim.attempt,
          times: claim.times,
          given: claim.given,
          signal: access.signal,
          log: nameLog(deps.context.writeLine, claim.feature),
          read: access.read,
          write: access.write,
          checkDestination: (destination) =>
            access.refuseLate(() => writeDestinationCheck(deps, claim, destination)),
        }),
    );

    const writeEnded = (ended: typeof result): Promise<void> =>
      deps.context.write((ktx) =>
        writeAttemptResult(ktx, deps, {
          sendID,
          attempt: claim.attempt,
          installed: claim.installed,
          tries: claim.tries,
          result: ended,
        }),
      );

    try {
      await writeEnded(result);
    } catch (error) {
      // A stopped host writes no more; the next start finds the cut attempt.
      if (signal.aborted) {
        throw error;
      }

      // The service answered and nixie could not record it, so the outcome is unknown, not lost.
      await writeEnded({ kind: 'unknown', reason: describeError(error) });
    }
  };

  const runProbe = async (due: SendRow): Promise<void> => {
    const found = await readProbeResult(due);

    if (found === 'held') {
      return;
    }

    const writeFound = (
      result: ProbeResult<unknown> | null,
      landed: Pick<Probed, 'hasLanded'> = {},
    ): Promise<void> =>
      deps.context.write((ktx) =>
        writeProbeResult(ktx, deps, {
          sendID: due.send_id,
          attempt: due.attempts,
          found: result,
          ...landed,
        }),
      );

    try {
      await writeFound(found);
    } catch (error) {
      // The probe changes nothing outside, so one whose next step can't be worked out runs again.
      if (signal.aborted || found === null || error instanceof SendFaultError) {
        throw error;
      }

      // The probe found the send and nixie could not record it, so the outcome is unknown, not lost.
      const landed: Pick<Probed, 'hasLanded'> = found.kind === 'landed' ? { hasLanded: true } : {};

      await writeFound({ kind: 'unknown' }, landed);
    }
  };

  // Null for a send with no probe. One whose operation or intent is gone cannot be probed either, and
  // its outcome stays unknown. Held for one that something holds since it fell due.
  const readProbeResult = async (due: SendRow): Promise<ProbeResult<unknown> | 'held' | null> => {
    const installed = deps.context.operations.get(due.operation);
    const send = installed?.operation.send;

    if (installed === undefined || send === undefined) {
      return { kind: 'unknown' };
    }

    // Work that goes on was probed before, so only its operation can have lost its probe since.
    if (send.probe === undefined && due.state === 'unknown') {
      return null;
    }

    const actionID = toTagged<ActionID>(due.action_id);

    const read = await deps.context.read(async (ktx) => {
      const facts = await readHoldFacts(ktx);

      return {
        intent: await readSendIntent(ktx.tx, deps.context.log, due, send),
        action: await deps.parts().actions.readAction(ktx, actionID),
        holds: await readSendHolds(ktx, facts, due, send.runsWhileHeld === true),
      };
    });

    if (read.holds.length > 0) {
      return 'held';
    }

    if (read.intent.kind !== 'present' || read.action === null) {
      return { kind: 'unknown' };
    }

    const intent = read.intent.value;
    const action = { actor: read.action.actor, cause: read.action.cause };

    return runWithinLimit<ProbeResult<unknown>>(
      deps,
      {
        feature: installed.feature,
        limitMs: send.timeLimitMs,
        signal,
        late: { kind: 'unknown' },
      },
      (access) =>
        runSendProbe(send, intent, {
          action,
          key: buildSendKey(due),
          attempt: due.attempts,
          times: {
            queuedAtMs: due.queued_at_ms,
            approvedAtMs: due.answered_at_ms,
            startedAtMs: due.last_attempt_at_ms,
          },
          isRestored: due.is_restored === 1,
          signal: access.signal,
          log: nameLog(deps.context.writeLine, installed.feature),
          read: access.read,
        }),
    );
  };

  // The end of its attempt could not be recorded and nothing runs it now, so whether it went is
  // unknown, as for an attempt that a crash cut.
  const runRecovery = (row: SendRow): Promise<void> =>
    deps.context.write(async (ktx) => {
      const current = await readSendRow(ktx, row.send_id);

      if (current?.state === 'attempting' && current.attempts === row.attempts) {
        await writeSendLost(ktx, deps, current);
      }
    });

  const runStep = (row: SendRow): Promise<void> =>
    match(row.state)
      .with('unknown', 'working', () => runProbe(row))
      .with('attempting', () => runRecovery(row))
      .otherwise(() => runAttempt(row));

  const runOne = async (row: SendRow, step: () => Promise<void>): Promise<void> => {
    try {
      await step();

      backoffUntilMs.delete(row.send_id);
      policyFaults.delete(row.send_id);

      clearBroken(row.send_id);
    } catch (error) {
      if (error instanceof ClosedClaimError) {
        return;
      }

      const nowMs = deps.context.clock.now();

      if (error instanceof PolicyFaultError || error instanceof SendFaultError) {
        const faults = (policyFaults.get(row.send_id) ?? 0) + 1;

        policyFaults.set(row.send_id, faults);
        backoffUntilMs.set(row.send_id, pickNextTryAt(nowMs, faults));

        await recordWaiting(row, error);

        // The fault came from inside a write, so the store works again.
        clearBroken(row.send_id);
      } else {
        backoffUntilMs.set(row.send_id, nowMs + failedWorkBackoffMs);

        await recordBroken(row.send_id, error);
      }
    } finally {
      running.delete(row.send_id);
      deps.wake();
    }
  };

  const startSend = (row: SendRow, lane: LaneUse | null, step: () => Promise<void>): void => {
    running.set(row.send_id, { lane, done: runOne(row, step) });
  };

  // What the worker needs of each send that goes on: whether something holds it, its lane once it may
  // go, and the time after which it may not start.
  const readOpenSends = (): Promise<readonly OpenSend[]> =>
    deps.context.read(async (ktx) => {
      const rows = await readOpenRows(ktx);
      const facts = await readHoldFacts(ktx);

      const open: OpenSend[] = [];

      for (const row of rows) {
        const send = deps.context.operations.get(row.operation)?.operation.send;

        const holds = await readSendHolds(ktx, facts, row, send?.runsWhileHeld === true);

        const isAway = isSendAway(deps.context.operations, row);

        open.push({
          row,

          // A hold keeps a send from going, never the record of one that may have gone.
          isFree: row.state === 'attempting' || (holds.length === 0 && !isAway),
          lane: await readLane(ktx, row, send),
          startBeforeMs: await readStartLimit(ktx, row, send),
        });
      }

      return open;
    });

  const readLane = async (
    ktx: KernelReadTx,
    row: SendRow,
    send: Send | undefined,
  ): Promise<LaneUse> => {
    const known = lanes.get(row.send_id);

    if (known !== undefined) {
      return known;
    }

    const intent =
      send?.lane === undefined ? null : await readSendIntent(ktx.tx, deps.context.log, row, send);

    const feature = row.operation.slice(0, row.operation.indexOf('.'));
    const readable = intent?.kind === 'present' ? intent : null;

    const contacts = await readRuledContacts(
      ktx,
      deps.context.log,
      toTagged<ActionID>(row.action_id),
    );

    const first = contacts === null || contacts === 'any' ? undefined : contacts[0];
    const lane = resolveLane(send, feature, readable, first?.origin ?? null);

    // An operation that is away may name a lane once it is back.
    if (send !== undefined) {
      lanes.set(row.send_id, lane);
    }

    return lane;
  };

  // The claim meets a start limit that can't be worked out, and says so in nixie's health.
  const readStartLimit = async (
    ktx: KernelReadTx,
    row: SendRow,
    send: Send | undefined,
  ): Promise<number | null> => {
    if (
      send?.startBeforeMs === undefined ||
      (row.state !== 'queued' && row.state !== 'waiting-answer')
    ) {
      return null;
    }

    const stamp = `${String(row.answered_at_ms)}/${String(row.last_attempt_at_ms)}`;
    const known = startLimits.get(row.send_id);

    if (known?.stamp === stamp) {
      return known.atMs;
    }

    const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

    if (intent.kind !== 'present') {
      return null;
    }

    try {
      const atMs = resolveStartBefore(send, intent.value, row);

      startLimits.set(row.send_id, { stamp, atMs });

      return atMs;
    } catch {
      return null;
    }
  };

  const clearEnded = (open: readonly OpenSend[]): void => {
    const live = {
      open: new Set(open.map((send) => send.row.send_id)),
      running: new Set(running.keys()),
    };

    for (const sendID of collectEndedWaits(backoffUntilMs.keys(), live)) {
      backoffUntilMs.delete(sendID);
      policyFaults.delete(sendID);

      clearBroken(sendID);
    }

    for (const known of [lanes, startLimits]) {
      for (const sendID of collectEndedWaits(known.keys(), live)) {
        known.delete(sendID);
      }
    }
  };

  // Starts each due send that has a place in its lane, ends each that may no longer start, records
  // each attempt that ended with nothing recorded, and returns when the next one falls due.
  const runWork = async (): Promise<number | null> => {
    const open = await readOpenSends();

    clearEnded(open);

    if (closing.signal.aborted) {
      return null;
    }

    const nowMs = deps.context.clock.now();
    const waitingAtMs: number[] = [];
    const due: OpenSend[] = [];

    for (const send of open) {
      const row = send.row;
      const backoffMs = backoffUntilMs.get(row.send_id) ?? 0;
      const dueAtMs = Math.max(row.next_attempt_at_ms ?? nowMs, backoffMs);

      // Past the last moment, not at it.
      const endsAtMs =
        send.startBeforeMs === null
          ? Number.POSITIVE_INFINITY
          : Math.max(send.startBeforeMs + 1, backoffMs);

      if (running.has(row.send_id)) {
        continue;
      }

      const canStart = send.isFree && row.state !== 'waiting-answer';

      // No attempt can follow the answer it waits for.
      const isStranded =
        send.isFree &&
        row.state === 'waiting-answer' &&
        deps.context.operations.get(row.operation)?.operation.send === undefined;

      if (endsAtMs <= nowMs) {
        startSend(row, null, () =>
          deps.context.write((ktx) => writeTooLate(ktx, deps, row.send_id)),
        );
      } else if (isStranded && backoffMs <= nowMs) {
        startSend(row, null, () =>
          deps.context.write((ktx) => writeOperationGone(ktx, deps, row.send_id)),
        );
      } else if (canStart && dueAtMs <= nowMs) {
        due.push(send);
      } else {
        const startsAtMs = canStart ? dueAtMs : Number.POSITIVE_INFINITY;

        waitingAtMs.push(Math.min(endsAtMs, startsAtMs));
      }
    }

    // A record of an attempt that ended reaches nothing outside, so it takes no place.
    for (const send of due.filter((ended) => ended.row.state === 'attempting')) {
      startSend(send.row, null, () => runStep(send.row));
    }

    const starts = new Set(
      collectStarts(
        due
          .filter((send) => send.row.state !== 'attempting')
          .map((send) => ({
            sendID: send.row.send_id,
            lane: send.lane.lane,
            atOnce: send.lane.atOnce,
          })),
        [...running.values()].flatMap((work) => (work.lane === null ? [] : [work.lane])),
      ),
    );

    // One that finds its lane full starts once another of the lane ends, which wakes the worker.
    for (const send of due.filter((ready) => starts.has(ready.row.send_id))) {
      startSend(send.row, send.lane, () => runStep(send.row));
    }

    const nextAtMs = Math.min(...waitingAtMs);

    return Number.isFinite(nextAtMs) ? nextAtMs : null;
  };

  const runLoop = async (): Promise<void> => {
    while (!closing.signal.aborted) {
      const wakeSignal = waker.arm();
      let nextAtMs: number | null;

      try {
        nextAtMs = await runWork();

        clearBroken(SEND_WORKER);
      } catch (error) {
        nextAtMs = deps.context.clock.now() + failedWorkBackoffMs;

        await recordBroken(SEND_WORKER, error);
      }

      const sleepMs =
        nextAtMs === null ? idleSleepMs : Math.max(0, nextAtMs - deps.context.clock.now());

      await deps.context.clock.sleep(
        Math.min(sleepMs, idleSleepMs),
        AbortSignal.any([wakeSignal, closing.signal]),
      );
    }
  };

  const close = async (): Promise<void> => {
    closing.abort();

    // The loop may start one last send as it ends, so its sends are counted after it.
    await Promise.allSettled([loop]);
    await Promise.allSettled([...running.values()].map((work) => work.done));
  };

  return {
    start: () => {
      loop ??= runLoop();
    },
    close,
    stop: async () => {
      stopping.abort();

      await close();
    },
  };
}
