import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import { readHoldFacts } from '../holds/read-holds.ts';
import { readSendHolds } from '../holds/read-send-holds.ts';
import { writeRestored } from '../holds/write-restored.ts';
import type { KernelContext, KernelParts, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { toStoredContacts } from '../places/to-stored-contacts.ts';
import { readGivenAtMs } from '../questions/read-given-at-ms.ts';
import type { ActionID, Hold, Outcome, SendID, WithdrawnBy } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import { isAskedMidway } from './decide/is-asked-midway.ts';
import { resolveProbeAt } from './resolve-probe-at.ts';
import { resolveStartBefore } from './resolve-start-before.ts';
import { readSendIntent } from './steps/read-send-intent.ts';
import { readSendRow } from './steps/read-send-row.ts';
import { writeSendLost } from './steps/write-send-lost.ts';
import { writeOwnerConfirmedOutcome, writeSendOutcome } from './steps/write-send-outcome.ts';
import { writeUnknownQuestion } from './steps/write-unknown-question.ts';
import type { AbandonedBy, QueuedSend, SendRow, SendState, Sends, SendsDeps } from './types.ts';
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
  const deps: SendsDeps = { context, parts, waiters, probes: new Map(), wake: waker.wake };
  const worker = createSendWorker(deps, waker);

  // Each wait for an outcome looks again when a hold may have begun.
  const looks = new Set<() => void>();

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

    // A send that something holds may wait for days, so its caller hears of it at once.
    const readOnce = async (): Promise<void> => {
      try {
        const read = await context.read(async (ktx) => ({
          outcome: await readSettledOutcome(ktx, deps, sendID),
          heldBy: await readHeldBy(ktx, context, sendID),
        }));

        if (read.outcome !== null || read.heldBy.length > 0) {
          settled.resolve(read.outcome);
        }
      } catch {
        finish();
      }
    };

    const look = (): void => {
      void readOnce();
    };

    looks.add(look);
    signal?.addEventListener('abort', finish, { once: true });

    if (signal?.aborted === true) {
      finish();
    }

    void sleepOut();
    look();

    try {
      return await settled.promise;
    } finally {
      remove();

      looks.delete(look);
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

      queued.set(draft.actionID, {
        sendID,
        operation: draft.operation,
        intent,
        retry: send.retry,
      });

      return sendID;
    },

    flush: async (ktx, actionID, impact) => {
      const queued = getDrafts(ktx);
      const draft = queued.get(actionID);

      queued.delete(actionID);

      if (draft === undefined) {
        return [];
      }

      const approval = await ktx.db
        .selectFrom('kernel_questions')
        .select(['question_id', 'raised_at_ms'])
        .where('action_id', '=', actionID)
        .where('reason', '=', 'ruling')
        .where('state', '=', 'answered')
        .where('choice', '=', 'approve')
        .orderBy('raised_at_ms', 'desc')
        .executeTakeFirst();

      const uses = impact.uses ?? [];
      const installed = context.operations.get(draft.operation);
      const broughtBy = installed?.broughtBy ?? null;

      const whenUnknown =
        installed?.operation.send?.whenUnknown ??
        context.whenUnknown[impact.changesData ? 'change' : 'read'];

      await ktx.append({
        kind: 'kernel.send-queued',
        subject: { type: 'kernel.send', id: draft.sendID },
        references: [{ role: 'about', target: { type: 'kernel.action', id: actionID } }],
        clear: {
          actionID,
          operation: draft.operation,
          askedAtMs: approval?.raised_at_ms ?? null,
          approvedAtMs:
            approval === undefined ? null : await readGivenAtMs(ktx, context, approval.question_id),
          ...(uses.length === 0
            ? {}
            : { uses: uses.map((used) => ({ type: used.type, id: used.id })) }),
          retry: { ...draft.retry },
          whenUnknown,
          ...(broughtBy === null ? {} : { broughtBy }),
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
    wake: () => {
      waker.wake();

      for (const look of looks) {
        look();
      }
    },
    readHeldBy: (ktx, sendID) => readHeldBy(ktx, context, sendID),
    readAnswerHolds: async (ktx, sendID) => {
      const row = await readSendRow(ktx, sendID);

      return row === undefined ? [] : readRowHolds(ktx, context, row);
    },
    readCanRetry: async (ktx, sendID) => {
      const row = await readSendRow(ktx, sendID);

      const send = context.operations.get(row?.operation ?? '')?.operation.send;

      if (row === undefined || send?.startBeforeMs === undefined) {
        return true;
      }

      const intent = await readSendIntent(ktx.tx, context.log, row, send);

      if (intent.kind !== 'present') {
        return true;
      }

      try {
        const startBeforeMs = resolveStartBefore(send, intent.value, row);

        return startBeforeMs === null || context.clock.now() <= startBeforeMs;
      } catch {
        // The attempt waits for the send's own code, as it does for the rules.
        return true;
      }
    },
    writeRestored: (ktx, copy) => writeRestored(ktx, deps, copy),

    abandonForCause: async (ktx, cause) => {
      // A probe goes on, and so does an open question about whether the send happened.
      const rows = await readSends(ktx, ['queued', 'working']);

      const stopped: SendRow[] = [];

      for (const row of rows) {
        const action = await parts().actions.readAction(ktx, toTagged<ActionID>(row.action_id));

        if (action?.cause.some((item) => isSameSubject(item, cause)) === true) {
          stopped.push(row);
        }
      }

      return writeAbandoned(ktx, stopped, 'stop');
    },

    abandonForForget: async (ktx, forgotten, readers) => {
      const named = new Set<string>(forgotten);
      const reading = new Set<string>(readers);

      // Why a send waits can quote its action, so the list drops it even for a send that goes on.
      ktx.afterCommit(() => {
        for (const actionID of [...named, ...reading]) {
          context.failures.clearSend(toTagged<ActionID>(actionID));
        }
      });

      const rows = await readSends(ktx, ['queued', 'waiting-answer', 'unknown', 'working']);

      // An action that only read what is forgotten keeps its record, so what may have gone is still
      // settled.
      const ended = rows.filter(
        (row) => named.has(row.action_id) || (row.state === 'queued' && reading.has(row.action_id)),
      );

      ktx.afterCommit(() => {
        for (const row of ended) {
          deps.probes.get(row.send_id)?.abort();
        }
      });

      return writeAbandoned(ktx, ended, 'forget');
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
            clear: {
              choice: 'retry',
              hasGiven: false,
              ...(answer.atMs === ktx.nowMs ? {} : { givenAtMs: answer.atMs }),
            },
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

      // Only an answer to the rules approves the places on its card.
      const places =
        row.held_by === 'ruling'
          ? await parts().actions.readPlaces(ktx, toTagged<ActionID>(row.action_id))
          : null;

      const payload = {
        ...(answer.given === null ? {} : { given: answer.given }),
        ...(row.held_by === 'ruling' ? { contacts: toStoredContacts(places?.contacts ?? []) } : {}),
      };

      // What the user filled in or approved is sealed, and copies the action, so a forget of the
      // action erases it.
      await ktx.append({
        kind: 'kernel.send-answered',
        subject: { type: 'kernel.send', id: sendID },
        clear: {
          choice: 'approve',
          hasGiven: answer.given !== null,
          ...(answer.atMs === ktx.nowMs ? {} : { givenAtMs: answer.atMs }),
        },
        ...(Object.keys(payload).length === 0
          ? {}
          : {
              payload,
              references: [
                { role: 'copies', target: { type: 'kernel.action', id: row.action_id } },
              ],
            }),
      });

      // The attempt that asked may have changed something, so its probe goes before the next one. The
      // service did answer, so the streak of unknown outcomes stays as it was.
      if (row.asked_midway_at_ms !== null && isAskedMidway(row)) {
        await ktx.append({
          kind: 'kernel.send-unknown',
          subject: { type: 'kernel.send', id: sendID },
          clear: {
            attempts: row.attempts,
            streak: row.unknown_streak,
            probeAtMs: resolveProbeAt(deps, row, row.asked_midway_at_ms, ktx.nowMs),
            reason: null,
          },
        });
      }

      ktx.afterCommit(deps.wake);
    },

    // An unknown send stays unknown when its question closes: its attempt may have happened, so a
    // withdrawn question about it is asked again.
    onQuestionClosed: async (ktx, sendID, state, by) => {
      const row = await readSendRow(ktx, sendID);

      if (row?.state === 'unknown' && row.next_attempt_at_ms === null && state === 'withdrawn') {
        await writeUnknownQuestion(ktx, deps, row, row.unknown_reason ?? 'probe-unknown');

        return;
      }

      if (row?.state !== 'waiting-answer') {
        return;
      }

      await writeSendOutcome(ktx, deps, row, {
        kind: 'abandoned',
        by: pickAbandonedBy(state, by),
      });
    },

    sweep: () =>
      context.write(async (ktx) => {
        const cut = await ktx.db
          .selectFrom('kernel_sends')
          .selectAll()
          .where('state', '=', 'attempting')
          .execute();

        for (const row of cut) {
          const isForgotten = await context.log.readIsErased(ktx.tx, {
            type: 'kernel.action',
            id: row.action_id,
          });

          await (isForgotten
            ? writeSendOutcome(ktx, deps, row, {
                kind: 'abandoned',
                by: 'forget',
                mayHaveGone: true,
              })
            : writeSendLost(ktx, deps, row));
        }
      }),

    start: worker.start,
    close: worker.close,
    stop: worker.stop,
  };
}

// What keeps the send's next attempt or probe waiting. An attempt that is out waits for nothing, and
// one that waits for the user's answer isn't held.
async function readHeldBy(
  ktx: KernelReadTx,
  context: KernelContext,
  sendID: string,
): Promise<readonly Hold[]> {
  const row = await readSendRow(ktx, sendID);

  return row === undefined || row.next_attempt_at_ms === null
    ? []
    : readRowHolds(ktx, context, row);
}

async function readRowHolds(
  ktx: KernelReadTx,
  context: KernelContext,
  row: SendRow,
): Promise<readonly Hold[]> {
  const send = context.operations.get(row.operation)?.operation.send;

  const facts = await readHoldFacts(ktx);

  return readSendHolds(ktx, facts, row, send?.runsWhileHeld === true);
}

function readSends(ktx: KernelWriteTx, states: readonly SendState[]): Promise<SendRow[]> {
  return ktx.db.selectFrom('kernel_sends').selectAll().where('state', 'in', states).execute();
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
