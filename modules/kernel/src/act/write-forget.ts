import { toTagged } from '@zgeoff/std';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ForgetResult } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';
import { parseOrNull } from './parse-or-null.ts';
import { readIntactEnvelopes } from './read-intact-envelopes.ts';
import type { ActDeps, ForgetRequest } from './types.ts';

const NOTHING_FORGOTTEN: ForgetResult = {
  erasedEvents: 0,
  erasedResults: 0,
  withdrawnQuestions: 0,
  abandonedSends: 0,
};

// Erases the subject, what nixie copied from it, the record of each action that wrote it, and the
// result of each that only opened it. The input of an action that only opened it stays, and so does
// what a send says. The sends of all these end, and their questions are withdrawn.
export async function writeForget(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ForgetRequest,
): Promise<ForgetResult> {
  const item = await deps.context.log.traceCopies(ktx.tx, request.subject);

  // An action forgotten by name has a send of its own, which no source names.
  const namedIDs = item.subjects
    .filter((subject) => subject.type === 'kernel.action')
    .map((subject) => toTagged<ActionID>(subject.id));

  const drawn = await readDrawnActions(deps, ktx, {
    item: request.subject,
    copied: item.copied,
    namedIDs,
  });

  const drawnIDs = [...drawn.keys()];

  const readerIDs = await readReadingActions(ktx, item.copied);
  const first = await eraseReached(deps, ktx, request, drawn);

  if (first.eventIDs.length === 0) {
    // Nothing holds words of a subject that only work was done for, so only the work ends.
    if (item.events.length === 0) {
      ktx.afterCommit(() => {
        deps.context.grants.abortRunning(item.subjects, request.actionID);
      });
    }

    return NOTHING_FORGOTTEN;
  }

  const abandonedSends = await deps
    .parts()
    .sends.abandonForForget(ktx, [...namedIDs, ...drawnIDs], readerIDs);

  // After the records, so a question whose input they held is withdrawn too.
  const withdrawnQuestions = await deps
    .parts()
    .questions.withdraw(ktx, { kind: 'forget', subject: request.subject }, first.eventIDs);

  // What ended a send or a question wrote to its action, so a second forget finds nothing left.
  const last = await eraseReached(deps, ktx, request, drawn);

  // The store's scrub never throws: one a reader blocks stays pending and is retried. Work still
  // running in a cause the forget erased is cut off once, so it can't write what was forgotten back;
  // the cause records no stop, and its next action runs.
  const cutOff = [...item.subjects, ...drawnIDs.map((id) => ({ type: 'kernel.action', id }))];

  ktx.afterCommit(() => {
    void deps.context.store.scrub();
    deps.context.grants.abortRunning(cutOff, request.actionID);
  });

  return {
    erasedEvents: first.itemEvents,
    erasedResults: first.results,
    withdrawnQuestions,
    abandonedSends,
    ...(first.mayLeaveQuotes || last.mayLeaveQuotes ? { mayLeaveQuotes: true } : {}),
  };
}

type DrawnLink = 'wrote' | 'opened';

type DrawnActions = ReadonlyMap<ActionID, DrawnLink>;

interface ReachedItem {
  readonly item: SubjectRef;

  // The item, and each subject that wholly copies it.
  readonly copied: readonly SubjectRef[];

  // Actions among those, which the trace erases by themselves.
  readonly namedIDs: readonly ActionID[];
}

// The actions that wrote the item, or opened it or a copy of it, and each answer that approved one of those,
// because an answer holds a copy of the result and of what the user edited. What only read such a
// result stays.
async function readDrawnActions(
  deps: ActDeps,
  ktx: KernelWriteTx,
  reached: ReachedItem,
): Promise<DrawnActions> {
  const drawn = new Map<ActionID, DrawnLink>();

  for (const subject of reached.copied) {
    for (const actionID of await readSourcedActions(ktx, subject)) {
      if (!drawn.has(actionID)) {
        const hasWritten = await readHasWritten(deps, ktx, actionID, reached.item);

        const link = hasWritten ? 'wrote' : 'opened';

        drawn.set(actionID, link);
      }
    }
  }

  for (const [actionID, link] of drawn) {
    const readers = await readSourcedActions(ktx, { type: 'kernel.action', id: actionID });

    for (const readerID of readers) {
      const reader = await ktx.db
        .selectFrom('kernel_actions')
        .select('operation')
        .where('action_id', '=', readerID)
        .executeTakeFirst();

      if (reader?.operation === 'kernel.answer' && drawn.get(readerID) !== 'wrote') {
        drawn.set(readerID, link);
      }
    }
  }

  for (const actionID of reached.namedIDs) {
    drawn.delete(actionID);
  }

  return drawn;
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

// Leaves out a damaged result, which can't say what the action wrote.
async function readHasWritten(
  deps: ActDeps,
  ktx: KernelWriteTx,
  actionID: ActionID,
  item: SubjectRef,
): Promise<boolean> {
  const log = deps.context.log;

  const linked = await log.traceCopies(ktx.tx, { type: 'kernel.action', id: actionID });

  const settledIDs = linked.events
    .filter((event) => event.kind === ACTION_SETTLED)
    .map((event) => event.eventID);

  const settled = await readIntactEnvelopes(log, ktx.tx, settledIDs);

  const written = settled.envelopes.flatMap(
    (event) => parseOrNull(() => parseActionClear(ACTION_SETTLED, event.clear))?.writes ?? [],
  );

  return written.some((wrote) => wrote.type === item.type && wrote.id === item.id);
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

interface Reached {
  readonly eventIDs: readonly string[];

  // How many events of the subject and its copies lost their words, and how many actions their result.
  readonly itemEvents: number;
  readonly results: number;
  readonly mayLeaveQuotes: boolean;
}

// Erases what the subject reaches as the log stands now, then the result of each action drawn on it.
async function eraseReached(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ForgetRequest,
  drawn: DrawnActions,
): Promise<Reached> {
  const log = deps.context.log;

  const traced = await log.traceCopies(ktx.tx, request.subject);

  const item = await log.erase(
    ktx.tx,
    { subject: request.subject, eventIDs: traced.events.map((event) => event.eventID) },
    request,
  );

  const eventIDs = [...item.erasedEventIDs];
  let results = 0;
  let mayLeaveQuotes = item.mayLeaveQuotes === true;

  for (const [actionID, link] of drawn) {
    const subject = { type: 'kernel.action', id: actionID };

    const erased = await log.erase(
      ktx.tx,
      { subject, eventIDs: await readDrawnEvents(deps, ktx, subject, link) },
      request,
    );

    eventIDs.push(...erased.erasedEventIDs);

    results += erased.erasedEventIDs.length > 0 ? 1 : 0;
    mayLeaveQuotes ||= erased.mayLeaveQuotes === true;
  }

  return { eventIDs, itemEvents: item.erasedEventIDs.length, results, mayLeaveQuotes };
}

const RECORD_KINDS = /^kernel\.(?:action-|question-|answer-held$|send-answered$)/u;

const RESULT_KINDS: ReadonlySet<string> = new Set([
  ACTION_SETTLED,
  'kernel.send-outcome',
  'kernel.question-raised',

  // Why a send of the action keeps failing, which can quote the service or the input.
  'kernel.worker-failing',
]);

// Of an action that wrote the subject, its whole record and its questions, because the input and the
// user's edits hold the subject's own words. Of any other, the result, the outcome of its send and
// its card. With either goes each line that repeats it to a model or a thread. A send's words stay.
async function readDrawnEvents(
  deps: ActDeps,
  ktx: KernelWriteTx,
  action: SubjectRef,
  link: DrawnLink,
): Promise<readonly string[]> {
  const linked = await deps.context.log.traceCopies(ktx.tx, action);
  const quotes = await deps.context.log.traceQuotes(ktx.tx, action);

  const recorded = linked.events.filter(
    (event) => RESULT_KINDS.has(event.kind) || (link === 'wrote' && RECORD_KINDS.test(event.kind)),
  );

  return [...new Set([...recorded, ...quotes.events].map((event) => event.eventID))];
}
