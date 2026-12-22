import { toTagged } from '@zgeoff/std';
import type { SubjectRef } from '../core-tier/types.ts';
import type { ForgetRequest, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ForgetResult } from '../types.ts';
import type { ActDeps } from './types.ts';

// Erases the subject's events, each event an erased event was copied from, and each event that
// copies a subject once all its events are erased; then the records, questions and queued sends of
// actions that drew on a wholly erased subject or an erased action. A scrub follows the commit.
export async function writeForget(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ForgetRequest,
): Promise<ForgetResult> {
  const by = { actorID: request.actorID, atMs: request.atMs };

  const followed = await eraseWithCopies(deps, ktx, request.subject, by);

  const erased = followed.eventIDs;
  let mayLeaveQuotes = followed.mayLeaveQuotes;

  const subjects = await readErasedSubjects(deps, ktx, request.subject, erased);
  const actionIDs = await readSourcedActions(ktx, subjects);
  const readers = await readReadingActions(ktx, subjects);

  // An action forgotten by name has a send of its own, which nothing else here finds.
  const forgotten = subjects
    .filter((subject) => subject.type === 'kernel.action')
    .map((subject) => toTagged<ActionID>(subject.id));

  const abandonedSends = await deps
    .parts()
    .sends.abandonForForget(ktx, [...new Set([...forgotten, ...actionIDs, ...readers])]);

  let erasedResults = 0;

  // Each erased result's action is erased with the subject, so work whose cause holds it is cut off.
  const cutOff = [...subjects];

  for (const actionID of actionIDs) {
    const subject = { type: 'kernel.action', id: actionID };

    const result = await deps.context.log.erase(ktx.tx, { subject }, by);

    erasedResults += result.erasedEventIDs.length > 0 ? 1 : 0;
    mayLeaveQuotes ||= result.mayLeaveQuotes === true;

    cutOff.push(subject);
  }

  // After the records, so a question whose input they held is withdrawn too.
  const withdrawnQuestions = await deps
    .parts()
    .questions.withdraw(ktx, { kind: 'forget', subject: request.subject }, erased);

  // The store's scrub never throws: one a reader blocks stays pending and is retried. Work still
  // running in a cause the forget erased is cut off once, so it can't write what was forgotten back;
  // the cause records no stop, and its next action runs.
  ktx.afterCommit(() => {
    void deps.context.store.scrub();
    deps.context.grants.abortRunning(cutOff, request.actionID);
  });

  return {
    erasedEvents: erased.length,
    erasedResults,
    withdrawnQuestions,
    abandonedSends,
    ...(mayLeaveQuotes ? { mayLeaveQuotes } : {}),
  };
}

interface Eraser {
  readonly actorID: string;
  readonly atMs: number;
}

interface ErasedEvents {
  readonly eventIDs: readonly string[];
  readonly mayLeaveQuotes: boolean;
}

async function eraseWithCopies(
  deps: ActDeps,
  ktx: KernelWriteTx,
  subject: SubjectRef,
  by: Eraser,
): Promise<ErasedEvents> {
  const log = deps.context.log;

  const first = await log.erase(ktx.tx, { subject }, by);

  const erased = [...first.erasedEventIDs];
  const pending = [...first.erasedEventIDs];
  let mayLeaveQuotes = first.mayLeaveQuotes === true;

  const followed = new Set([`${subject.type}/${subject.id}`]);

  for (let eventID = pending.shift(); eventID !== undefined; eventID = pending.shift()) {
    const envelope = await log.readEnvelope(ktx.tx, eventID);

    if (envelope === null) {
      continue;
    }

    const linked = collectCopiedFrom(envelope.references);
    const key = `${envelope.subject.type}/${envelope.subject.id}`;

    // A copy of a subject that keeps other events may copy only those, so it stays.
    const isWhollyErased = await log.readIsErased(ktx.tx, envelope.subject);

    if (isWhollyErased && !followed.has(key)) {
      followed.add(key);
      linked.push(...(await log.readCopies(ktx.tx, envelope.subject)));
    }

    for (const target of linked) {
      const next = await log.erase(ktx.tx, { eventID: target }, by);

      erased.push(...next.erasedEventIDs);
      pending.push(...next.erasedEventIDs);

      mayLeaveQuotes ||= next.mayLeaveQuotes === true;
    }
  }

  return { eventIDs: erased, mayLeaveQuotes };
}

function collectCopiedFrom(
  references: readonly { readonly role: string; readonly target: SubjectRef }[],
): string[] {
  return references
    .filter((reference) => reference.role === 'copied-from' && reference.target.type === 'event')
    .map((reference) => reference.target.id);
}

async function readErasedSubjects(
  deps: ActDeps,
  ktx: KernelWriteTx,
  subject: SubjectRef,
  erased: readonly string[],
): Promise<readonly SubjectRef[]> {
  const found = new Map([[`${subject.type}/${subject.id}`, subject]]);

  for (const eventID of erased) {
    const envelope = await deps.context.log.readEnvelope(ktx.tx, eventID);

    if (envelope === null) {
      continue;
    }

    const isWhollyErased = await deps.context.log.readIsErased(ktx.tx, envelope.subject);

    if (isWhollyErased) {
      found.set(`${envelope.subject.type}/${envelope.subject.id}`, envelope.subject);
    }
  }

  return [...found.values()];
}

// An answer holds a copy of the result it approved, so what draws on a found action is found too.
async function readSourcedActions(
  ktx: KernelWriteTx,
  subjects: readonly SubjectRef[],
): Promise<readonly ActionID[]> {
  const actionIDs = new Set<ActionID>();

  const pending = [...subjects];

  for (let subject = pending.shift(); subject !== undefined; subject = pending.shift()) {
    const rows = await ktx.db
      .selectFrom('kernel_action_sources')
      .select('action_id')
      .where('subject_type', '=', subject.type)
      .where('subject_id', '=', subject.id)
      .execute();

    for (const row of rows) {
      const actionID = toTagged<ActionID>(row.action_id);

      if (!actionIDs.has(actionID)) {
        actionIDs.add(actionID);
        pending.push({ type: 'kernel.action', id: actionID });
      }
    }
  }

  return [...actionIDs];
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
