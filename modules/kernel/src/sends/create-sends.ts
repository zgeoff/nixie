import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import { writeRestored } from '../holds/write-restored.ts';
import type { KernelContext, KernelParts, KernelWriteTx, Sends } from '../kernel-parts.ts';
import type { ActionID, Outcome, SendID, WithdrawnBy } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import { hasOnlyRefusals } from './has-only-refusals.ts';
import { readSendRow } from './steps/read-send-row.ts';
import { writeOwnerConfirmedOutcome, writeSendOutcome } from './steps/write-send-outcome.ts';
import {
  writeSendUnknown,
  writeUnknownForOwner,
  writeUnknownQuestion,
} from './steps/write-send-unknown.ts';
import type { AbandonedBy, QueuedSend, SendRow, SendsDeps } from './types.ts';
import { createOutcomeWaiters } from './worker/create-outcome-waiters.ts';
import { createSendWorker } from './worker/create-send-worker.ts';
import { readSettledOutcome } from './worker/read-settled-outcome.ts';

// Commits each send's intent with its action, attempts it after commit outside any transaction,
// settles unknown outcomes, and recovers attempts a crash cut.
export function createSends(context: KernelContext, parts: KernelParts): Sends {
  // Each transaction owns the drafts its applies collected, so a transaction that rolls back, or
  // that a wait abandons, takes its drafts with it, and the next one starts with none.
  const drafts = new WeakMap<WriteTransaction, Map<string, QueuedSend>>();

  const getDrafts = (ktx: KernelWriteTx): Map<string, QueuedSend> => {
    const held = drafts.get(ktx.tx) ?? new Map<string, QueuedSend>();

    drafts.set(ktx.tx, held);

    return held;
  };

  const waiters = createOutcomeWaiters();
  const waker = createWaker();
  const deps: SendsDeps = { context, parts, waiters, wake: waker.wake };
  const worker = createSendWorker(deps, waker);

  const writeAbandoned = async (
    ktx: KernelWriteTx,
    rows: readonly SendRow[],
    by: AbandonedBy,
  ): Promise<number> => {
    for (const row of rows) {
      await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by });
    }

    return rows.length;
  };

  const waitForOutcome = async (
    sendID: SendID,
    waitMs: number,
    signal?: AbortSignal,
  ): Promise<Outcome<unknown> | null> => {
    const settled = Promise.withResolvers<Outcome<unknown> | null>();

    const timer = new AbortController();

    const finish = (): void => {
      settled.resolve(null);
    };

    const remove = waiters.add(sendID, settled.resolve);

    const sleepOut = async (): Promise<void> => {
      await context.clock.sleep(waitMs, timer.signal);

      settled.resolve(null);
    };

    const readOnce = async (): Promise<void> => {
      try {
        const outcome = await context.read((ktx) => readSettledOutcome(ktx, deps, sendID));

        if (outcome !== null) {
          settled.resolve(outcome);
        }
      } catch {
        finish();
      }
    };

    signal?.addEventListener('abort', finish, { once: true });

    if (signal?.aborted === true) {
      finish();
    }

    void sleepOut();
    void readOnce();

    try {
      return await settled.promise;
    } finally {
      remove();

      timer.abort();
      signal?.removeEventListener('abort', finish);
    }
  };

  return {
    collect: (ktx, draft) => {
      const queued = getDrafts(ktx);

      if (queued.has(draft.actionID)) {
        throw new Error(
          `${draft.operation} sent twice in one action; an operation sends at most once`,
        );
      }

      const send = context.operations.get(draft.operation)?.operation.send;

      if (send === undefined) {
        throw new Error(`${draft.operation} declares no send`);
      }

      const sendID = toTagged<SendID>(context.ids.uuid());
      const intent = z.json().parse(send.intent.parse(draft.intent));
      const reread = send.intent.safeParse(intent);
      const rereadJSON = reread.success ? z.json().safeParse(reread.data) : null;

      // The kernel stores the intent and parses it again before each attempt, maybe after a restart.
      if (
        rereadJSON?.success !== true ||
        JSON.stringify(rereadJSON.data) !== JSON.stringify(intent)
      ) {
        throw new Error(
          `${draft.operation}'s send intent changes when it is stored and read again; its schema must not transform`,
        );
      }

      queued.set(draft.actionID, { sendID, operation: draft.operation, intent });

      return sendID;
    },

    flush: async (ktx, actionID, uses) => {
      const queued = getDrafts(ktx);
      const draft = queued.get(actionID);

      queued.delete(actionID);

      if (draft === undefined) {
        return [];
      }

      const approval = await ktx.db
        .selectFrom('kernel_questions')
        .select(['raised_at_ms', 'closed_at_ms'])
        .where('action_id', '=', actionID)
        .where('reason', '=', 'ruling')
        .where('state', '=', 'answered')
        .where('choice', '=', 'approve')
        .orderBy('raised_at_ms', 'desc')
        .executeTakeFirst();

      await ktx.append({
        kind: 'kernel.send-queued',
        subject: { type: 'kernel.send', id: draft.sendID },
        references: [{ role: 'about', target: { type: 'kernel.action', id: actionID } }],
        clear: {
          actionID,
          operation: draft.operation,
          askedAtMs: approval?.raised_at_ms ?? null,
          approvedAtMs: approval?.closed_at_ms ?? null,
          ...(uses.length === 0
            ? {}
            : { uses: uses.map((used) => ({ type: used.type, id: used.id })) }),
        },
        payload: { intent: draft.intent },
      });

      ktx.afterCommit(deps.wake);

      return [draft.sendID];
    },

    discard: (ktx, actionID) => {
      getDrafts(ktx).delete(actionID);
    },

    waitForOutcome,
    wake: waker.wake,
    writeRestored: (ktx, copy) => writeRestored(ktx, deps, copy),

    abandonForCause: async (ktx, cause) => {
      const rows = await readQueued(ktx);

      const stopped: SendRow[] = [];

      for (const row of rows) {
        const action = await parts().actions.readAction(ktx, toTagged<ActionID>(row.action_id));

        if (action?.cause.some((item) => isSameSubject(item, cause)) === true) {
          stopped.push(row);
        }
      }

      return writeAbandoned(ktx, stopped, 'stop');
    },

    abandonForForget: async (ktx, actionIDs) => {
      const forgotten = new Set<string>(actionIDs);

      const rows = await readQueued(ktx);

      return writeAbandoned(
        ktx,
        rows.filter((row) => forgotten.has(row.action_id)),
        'forget',
      );
    },

    onUnknownAnswered: async (ktx, sendID, answer) => {
      const row = await readSendRow(ktx, sendID);

      if (row?.state !== 'unknown' || row.next_attempt_at_ms !== null) {
        return;
      }

      await match(answer.choice)
        .with('retry', async () => {
          await ktx.append({
            kind: 'kernel.send-answered',
            subject: { type: 'kernel.send', id: sendID },
            clear: { choice: 'retry', hasGiven: false },
          });

          ktx.afterCommit(deps.wake);
        })
        .with('happened', () => writeOwnerConfirmedOutcome(ktx, deps, row, answer.by.id))
        .with('drop', () => writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'owner' }))
        .exhaustive();
    },

    onAttemptAnswered: async (ktx, sendID, answer) => {
      const row = await readSendRow(ktx, sendID);

      if (row?.state !== 'waiting-answer') {
        return;
      }

      if (answer.choice === 'reject') {
        await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'owner' });

        return;
      }

      // What the user filled in is sealed, and copies the action, so a forget of the action erases it.
      await ktx.append({
        kind: 'kernel.send-answered',
        subject: { type: 'kernel.send', id: sendID },
        clear: { choice: 'approve', hasGiven: answer.given !== null },
        ...(answer.given === null
          ? {}
          : {
              payload: { given: answer.given },
              references: [
                { role: 'copies', target: { type: 'kernel.action', id: row.action_id } },
              ],
            }),
      });

      ktx.afterCommit(deps.wake);
    },

    // Nothing went out, so trying again needs no check that it happened, and dropping it fails it
    // with the service's reason.
    onRefusedAnswered: async (ktx, sendID, answer) => {
      const row = await readSendRow(ktx, sendID);

      if (row?.state !== 'waiting-answer') {
        return;
      }

      await match(answer.choice)
        .with('retry', async () => {
          await ktx.append({
            kind: 'kernel.send-answered',
            subject: { type: 'kernel.send', id: sendID },
            clear: { choice: 'retry', hasGiven: false },
          });

          ktx.afterCommit(deps.wake);
        })
        .with('drop', () =>
          writeSendOutcome(ktx, deps, row, { kind: 'failed', reason: answer.refusal }),
        )
        .exhaustive();
    },

    // An unknown send stays unknown when its question closes: its attempt may have happened, so a
    // withdrawn question about it is asked again. A send held after its last refusal sent nothing,
    // so it is always called off.
    onQuestionClosed: async (ktx, sendID, state, by) => {
      const row = await readSendRow(ktx, sendID);

      if (row?.state === 'unknown' && row.next_attempt_at_ms === null && state === 'withdrawn') {
        await writeUnknownQuestion(ktx, deps, row);

        return;
      }

      if (row?.state !== 'waiting-answer') {
        return;
      }

      await (row.held_by === 'refusals' || hasOnlyRefusals(row)
        ? writeSendOutcome(ktx, deps, row, {
            kind: 'abandoned',
            by: pickAbandonedBy(state, by),
          })
        : writeUnknownForOwner(ktx, deps, row, 'attempt-closed'));
    },

    sweep: () =>
      context.write(async (ktx) => {
        const cut = await ktx.db
          .selectFrom('kernel_sends')
          .selectAll()
          .where('state', '=', 'attempting')
          .execute();

        for (const row of cut) {
          await writeSendUnknown(ktx, deps, row);
        }
      }),

    start: worker.start,
    stop: worker.stop,
  };
}

// A stop or a forget ends only a queued send with no effect yet; one whose attempt may have happened
// goes on, as the contract says.
function readQueued(ktx: KernelWriteTx): Promise<SendRow[]> {
  return ktx.db
    .selectFrom('kernel_sends')
    .selectAll()
    .where('state', '=', 'queued')
    .whereRef('refused_count', '=', 'attempts')
    .execute();
}

function isSameSubject(left: SubjectRef, right: SubjectRef): boolean {
  return left.type === right.type && left.id === right.id;
}

// Taking a question back, and a change in what the send uses, both call the send off as a stop does.
function pickAbandonedBy(state: 'expired' | 'withdrawn', by: WithdrawnBy | null): AbandonedBy {
  if (state === 'expired' || by === null) {
    return 'ruling';
  }

  return by.kind === 'forget' ? 'forget' : 'stop';
}
