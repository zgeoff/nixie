import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { describeError } from '../../act/describe-error.ts';
import { PolicyFaultError } from '../../act/policy-fault-error.ts';
import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import type { ActionID, ProbeResult } from '../../types.ts';
import type { Waker } from '../../wake/create-waker.ts';
import { buildSendKey } from '../build-send-key.ts';
import { failedWorkBackoffMs, idleSleepMs, maxRunningSends, onlySendPlace } from '../constants.ts';
import { collectEndedWaits } from '../decide/collect-ended-waits.ts';
import { pickFaultRetryAt } from '../decide/pick-fault-retry-at.ts';
import { readSendIntent } from '../steps/read-send-intent.ts';
import { readSendRow } from '../steps/read-send-row.ts';
import { writeAttemptResult } from '../steps/write-attempt-result.ts';
import { writeClaim } from '../steps/write-claim.ts';
import { writeDestinationCheck } from '../steps/write-destination-check.ts';
import { writeProbeResult } from '../steps/write-probe-result.ts';
import { writeSendUnknown } from '../steps/write-send-unknown.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { runSendAttempt } from './run-send-attempt.ts';
import { runSendProbe } from './run-send-probe.ts';
import { runWithStoreAccess } from './run-with-store-access.ts';

export interface SendWorker {
  readonly start: () => void;

  // Claims no more sends, and resolves once each attempt and probe under way is recorded.
  readonly close: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

// The name its failures show under, beside the workers' names.
const SEND_WORKER = 'kernel.sends';

class ClosedClaimError extends Error {
  override readonly name = 'ClosedClaimError';
}

// Runs each due send: a claim transaction, the attempt outside any transaction, then an outcome
// transaction. A probe runs the same way for an unknown send whose probe time has come.
export function createSendWorker(deps: SendsDeps, waker: Waker): SendWorker {
  const running = new Map<string, Promise<void>>();
  const backoffUntilMs = new Map<string, number>();

  // How often in a row the policy broke on each send. A restart forgets it, and asks again at once.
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
    });
  };

  const clearBroken = (work: string): void => {
    if (brokenWork.delete(work) && brokenWork.size === 0) {
      deps.context.failures.clearWorker(SEND_WORKER);
    }
  };

  const recordWaiting = async (row: SendRow, fault: PolicyFaultError): Promise<void> => {
    if (signal.aborted) {
      return;
    }

    await deps.context.failures.recordFailure({
      worker: SEND_WORKER,
      reason: fault.message,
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

    const result = await runWithStoreAccess(deps, claim.feature, (access) =>
      runSendAttempt(claim.send, claim.intent, {
        action: claim.origin,
        key: claim.key,
        attempt: claim.attempt,
        times: claim.times,
        given: claim.given,
        signal,
        ...access,
        checkDestination: (destination) => writeDestinationCheck(deps, claim, destination),
      }),
    );

    const writeEnded = (ended: typeof result): Promise<void> =>
      deps.context.write((ktx) =>
        writeAttemptResult(ktx, deps, {
          sendID,
          attempt: claim.attempt,
          installed: claim.installed,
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

    const writeFound = (result: ProbeResult<unknown>): Promise<void> =>
      deps.context.write((ktx) => writeProbeResult(ktx, deps, due.send_id, result));

    try {
      await writeFound(found);
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      // The probe found the send and nixie could not record it, so the outcome is unknown, not lost.
      await writeFound({ kind: 'unknown' });
    }
  };

  // A send whose operation or intent is gone cannot be probed, so its outcome stays unknown.
  const readProbeResult = async (due: SendRow): Promise<ProbeResult<unknown>> => {
    const installed = deps.context.operations.get(due.operation);
    const send = installed?.operation.send;

    if (installed === undefined || send === undefined) {
      return { kind: 'unknown' };
    }

    const actionID = toTagged<ActionID>(due.action_id);

    const read = await deps.context.read(async (ktx) => ({
      intent: await readSendIntent(ktx.tx, deps.context.log, due, send),
      action: await deps.parts().actions.readAction(ktx, actionID),
    }));

    if (read.intent.kind !== 'present' || read.action === null) {
      return { kind: 'unknown' };
    }

    const intent = read.intent.value;
    const action = { actor: read.action.actor, cause: read.action.cause };

    return runWithStoreAccess(deps, installed.feature, (access) =>
      runSendProbe(send, intent, {
        action,
        key: buildSendKey(due.action_id, onlySendPlace),
        attempt: due.attempts,
        times: { queuedAtMs: due.queued_at_ms, startedAtMs: due.last_attempt_at_ms },
        signal,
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
        await writeSendUnknown(ktx, deps, current);
      }
    });

  const runStep = (row: SendRow): Promise<void> =>
    match(row.state)
      .with('unknown', () => runProbe(row))
      .with('attempting', () => runRecovery(row))
      .otherwise(() => runAttempt(row));

  const runOne = async (row: SendRow): Promise<void> => {
    try {
      await runStep(row);

      backoffUntilMs.delete(row.send_id);
      policyFaults.delete(row.send_id);

      clearBroken(row.send_id);
    } catch (error) {
      if (error instanceof ClosedClaimError) {
        return;
      }

      const nowMs = deps.context.clock.now();

      if (error instanceof PolicyFaultError) {
        const faults = (policyFaults.get(row.send_id) ?? 0) + 1;

        policyFaults.set(row.send_id, faults);
        backoffUntilMs.set(row.send_id, pickFaultRetryAt(nowMs, faults));

        await recordWaiting(row, error);

        // The policy ran inside a write, so the store works again.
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

  // Starts each due send not already running, and each attempt that ended with nothing recorded, and
  // returns when the next one falls due.
  const runWork = async (): Promise<number | null> => {
    const sends = await deps.context.read(async (ktx) => {
      const due = await ktx.db
        .selectFrom('kernel_sends')
        .selectAll()
        .where('state', 'in', ['queued', 'unknown'])
        .where('next_attempt_at_ms', 'is not', null)
        .orderBy('next_attempt_at_ms')
        .execute();

      const attempting = await ktx.db
        .selectFrom('kernel_sends')
        .selectAll()
        .where('state', '=', 'attempting')
        .execute();

      const facts = await readHoldFacts(ktx);

      const free: SendRow[] = [];

      for (const row of due) {
        const holds = await readSendHolds(ktx, facts, row);

        if (holds.length === 0) {
          free.push(row);
        }
      }

      // A hold keeps a send from going, never the record of one that may have gone.
      return { open: [...due, ...attempting], free: [...free, ...attempting] };
    });

    const endedIDs = collectEndedWaits(backoffUntilMs.keys(), {
      open: new Set(sends.open.map((row) => row.send_id)),
      running: new Set(running.keys()),
    });

    for (const sendID of endedIDs) {
      backoffUntilMs.delete(sendID);
      policyFaults.delete(sendID);

      clearBroken(sendID);
    }

    const nowMs = deps.context.clock.now();
    const waitingAtMs: number[] = [];

    for (const row of closing.signal.aborted ? [] : sends.free) {
      const dueAtMs = Math.max(
        row.next_attempt_at_ms ?? nowMs,
        backoffUntilMs.get(row.send_id) ?? 0,
      );

      if (running.has(row.send_id)) {
        continue;
      }

      if (dueAtMs > nowMs || running.size >= maxRunningSends) {
        waitingAtMs.push(dueAtMs);
        continue;
      }

      running.set(row.send_id, runOne(row));
    }

    return waitingAtMs.length === 0 || running.size >= maxRunningSends
      ? null
      : Math.min(...waitingAtMs);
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
    await Promise.allSettled(running.values());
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
