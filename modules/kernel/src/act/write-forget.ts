import { ERASED_KIND } from '@heynixie/events';
import { toTagged } from '@zgeoff/std';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ForgetResult } from '../types.ts';
import { readEventsAfter } from './read-events-after.ts';
import type { ActDeps, ForgetRequest } from './types.ts';

const NOTHING_FORGOTTEN: ForgetResult = {
  erasedEvents: 0,
  erasedResults: 0,
  withdrawnQuestions: 0,
  abandonedSends: 0,
};

// Erases the subject and what copies it, quotes it or was copied from it, then the same for each
// action that drew on one of those, and stops there. The sends of those actions end, and their
// questions are withdrawn. It writes nothing when all of that is forgotten already.
export async function writeForget(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ForgetRequest,
): Promise<ForgetResult> {
  const log = deps.context.log;

  const startSeq = await log.readHeadSeq(ktx.tx);
  const item = await log.traceCopies(ktx.tx, [request.subject]);

  // An action forgotten by name has a send of its own, which no source names.
  const namedIDs = item.subjects
    .filter((subject) => subject.type === 'kernel.action')
    .map((subject) => toTagged<ActionID>(subject.id));

  const drawnIDs = await readDrawnActions(ktx, item.subjects, namedIDs);
  const readerIDs = await readReadingActions(ktx, item.subjects);
  const ended = await readEndedSendEvents(ktx, deps, namedIDs);

  const first = await log.erase(
    ktx.tx,
    {
      subject: request.subject,
      eventIDs: [...item.events.map((event) => event.eventID), ...ended],
    },
    request,
  );

  const drawn = await eraseActions(deps, ktx, drawnIDs, request);

  if (first.erasedEventIDs.length === 0 && drawn.eventIDs.length === 0) {
    // Nothing holds words of a subject that only work was done for, so only the work ends.
    if (item.events.length === 0) {
      ktx.afterCommit(() => {
        deps.context.grants.abortRunning(item.subjects, request.actionID);
      });
    }

    return NOTHING_FORGOTTEN;
  }

  const actionIDs = [...namedIDs, ...drawnIDs];

  const abandonedSends = await deps.parts().sends.abandonForForget(ktx, actionIDs, readerIDs);

  // After the records, so a question whose input they held is withdrawn too.
  const withdrawnQuestions = await deps
    .parts()
    .questions.withdraw(ktx, { kind: 'forget', subject: request.subject }, [
      ...first.erasedEventIDs,
      ...drawn.eventIDs,
    ]);

  // What ended a send or a question wrote to its action, so a second forget finds nothing left.
  await eraseActions(deps, ktx, actionIDs, request);

  const mayLeaveQuotes = await readHasLostClear(deps, ktx, startSeq);

  // The store's scrub never throws: one a reader blocks stays pending and is retried. Work still
  // running in a cause the forget erased is cut off once, so it can't write what was forgotten back;
  // the cause records no stop, and its next action runs.
  const cutOff = [...item.subjects, ...drawnIDs.map((id) => ({ type: 'kernel.action', id }))];

  ktx.afterCommit(() => {
    void deps.context.store.scrub();
    deps.context.grants.abortRunning(cutOff, request.actionID);
  });

  return {
    erasedEvents: first.erasedEventIDs.length,
    erasedResults: drawn.erased,
    withdrawnQuestions,
    abandonedSends,
    ...(mayLeaveQuotes ? { mayLeaveQuotes } : {}),
  };
}

// The actions that drew on one of the subjects, and each answer that approved one of those, because
// an answer holds a copy of the result. What only read such a result stays.
async function readDrawnActions(
  ktx: KernelWriteTx,
  subjects: readonly SubjectRef[],
  namedIDs: readonly ActionID[],
): Promise<readonly ActionID[]> {
  const drawnIDs = new Set<ActionID>();

  for (const subject of subjects) {
    for (const actionID of await readSourcedActions(ktx, subject)) {
      drawnIDs.add(actionID);
    }
  }

  for (const actionID of drawnIDs) {
    const readers = await readSourcedActions(ktx, { type: 'kernel.action', id: actionID });

    for (const readerID of readers) {
      const reader = await ktx.db
        .selectFrom('kernel_actions')
        .select('operation')
        .where('action_id', '=', readerID)
        .executeTakeFirst();

      if (reader?.operation === 'kernel.answer') {
        drawnIDs.add(readerID);
      }
    }
  }

  return [...drawnIDs].filter((actionID) => !namedIDs.includes(actionID));
}

async function readSourcedActions(
  ktx: KernelWriteTx,
  subject: SubjectRef,
): Promise<readonly ActionID[]> {
  const rows = await ktx.db
    .selectFrom('kernel_action_sources')
    .select('action_id')
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .execute();

  return rows.map((row) => toTagged<ActionID>(row.action_id));
}

// The actions that read an erased subject, so a queued send drawn from it never goes out.
async function readReadingActions(
  ktx: KernelWriteTx,
  subjects: readonly SubjectRef[],
): Promise<readonly ActionID[]> {
  const actionIDs = new Set<ActionID>();

  for (const subject of subjects) {
    const rows = await ktx.db
      .selectFrom('kernel_action_reads')
      .select('action_id')
      .where('subject_type', '=', subject.type)
      .where('subject_id', '=', subject.id)
      .execute();

    for (const row of rows) {
      actionIDs.add(toTagged<ActionID>(row.action_id));
    }
  }

  return [...actionIDs];
}

// An attempt still needs what its send was to say, so only a send that has ended is erased.
async function readEndedSendEvents(
  ktx: KernelWriteTx,
  deps: ActDeps,
  actionIDs: readonly ActionID[],
): Promise<readonly string[]> {
  const eventIDs: string[] = [];

  for (const actionID of actionIDs) {
    const rows = await ktx.db
      .selectFrom('kernel_sends')
      .select('send_id')
      .where('action_id', '=', actionID)
      .where('outcome_event_id', 'is not', null)
      .execute();

    for (const row of rows) {
      const traced = await deps.context.log.traceCopies(ktx.tx, [
        { type: 'kernel.send', id: row.send_id },
      ]);

      eventIDs.push(...traced.events.map((event) => event.eventID));
    }
  }

  return eventIDs;
}

interface ErasedActions {
  readonly eventIDs: readonly string[];

  // How many of the actions lost something.
  readonly erased: number;
}

// Erases each action, what copies or quotes it, and what its ended sends were to say.
async function eraseActions(
  deps: ActDeps,
  ktx: KernelWriteTx,
  actionIDs: readonly ActionID[],
  by: ForgetRequest,
): Promise<ErasedActions> {
  const log = deps.context.log;
  const eventIDs: string[] = [];
  let erased = 0;

  for (const actionID of actionIDs) {
    const subject = { type: 'kernel.action', id: actionID };

    const traced = await log.traceCopies(ktx.tx, [subject]);
    const sent = await readEndedSendEvents(ktx, deps, [actionID]);

    const result = await log.erase(
      ktx.tx,
      { subject, eventIDs: [...traced.events.map((event) => event.eventID), ...sent] },
      by,
    );

    eventIDs.push(...result.erasedEventIDs);

    erased += result.erasedEventIDs.length > 0 ? 1 : 0;
  }

  return { eventIDs, erased };
}

// Whether anything erased since the seq had lost its clear fields, which could name a quote. Read from
// the log's own records, so it counts what the end of a send or a question erased too.
async function readHasLostClear(
  deps: ActDeps,
  ktx: KernelWriteTx,
  afterSeq: number,
): Promise<boolean> {
  const log = deps.context.log;

  const events = await readEventsAfter(log, ktx.tx, afterSeq);

  const erasedIDs = events
    .filter((event) => event.kind === ERASED_KIND)
    .flatMap((event) => event.references.map((reference) => reference.target.id));

  const erased = await log.readEnvelopes(ktx.tx, erasedIDs);

  return [...erased.values()].some((event) => event.isClearLost === true);
}
