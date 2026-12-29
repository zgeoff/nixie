import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { collectWithheld } from '../runs/collect-withheld.ts';
import { pickAllowed, pickColumnKind } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope, When } from '../types.ts';
import { formatSortedJSON } from './format-sorted-json.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';
import { readCallingThread } from './read-calling-thread.ts';
import { toLastingCause } from './to-lasting-cause.ts';
import type { TriggerDeps, WaitDraft } from './types.ts';

export interface ThreadWait {
  readonly when: When;

  // The thread to wake, or undefined for the one that asks.
  readonly threadID: string | undefined;
  readonly untilMs: number | undefined;
  readonly windowMs: number | undefined;
}

export type ThreadDraft =
  | { readonly kind: 'draft'; readonly threadID: string; readonly draft: WaitDraft }
  | { readonly kind: 'refused'; readonly path: 'thread'; readonly reason: string };

// A wait that a thread sets for itself or for another, or that the user sets for one. Its key is a
// digest of what it asks for and the limits it hears under, so asking for the same again finds the
// same wait, a caller with other limits changes no wait but its own, and the match stays sealed.
export async function readThreadDraft(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'operationsFor' | 'waits' | 'targets'>,
  action: ActionOrigin,
  wait: ThreadWait,
): Promise<ThreadDraft> {
  const caller = await readCallingThread(tx, action.cause);

  const target =
    deps.targets === undefined || wait.threadID === undefined
      ? null
      : await deps.targets.readClientInbox(tx.wired, { threadID: wait.threadID, action });

  if (target?.kind === 'refused') {
    return { kind: 'refused', path: 'thread', reason: target.reason };
  }

  const threadID = target?.inboxID ?? wait.threadID ?? caller?.thread_id;

  if (threadID === undefined) {
    return {
      kind: 'refused',
      path: 'thread',
      reason: 'No thread asks for this trigger, so name the thread to wake.',
    };
  }

  const woken = await readThreadRow(tx, threadID);

  if (woken?.state !== 'open') {
    return {
      kind: 'refused',
      path: 'thread',
      reason: 'No thread that is still open has that ID. Name an open one, or leave it out.',
    };
  }

  const column = deps.operationsFor(pickColumnKind(woken));
  const allowed = pickAllowed(woken, deps.operationsFor, () => false);
  const isOwn = caller?.thread_id === woken.thread_id;

  const grant: WaitGrant = {
    kind: pickColumnKind(woken),

    // null while nothing narrows the thread, so a row that the table gains later counts.
    operations: allowed.operations.length === column.length ? null : allowed.operations,
    ceiling:
      caller === null || isOwn
        ? null
        : { kind: pickColumnKind(caller), withheld: collectWithheld(caller, deps.operationsFor) },
    onlyUses: isOwn ? action.onlyUses : [...action.onlyUses, ...allowed.onlyUses],
  };

  return {
    kind: 'draft',
    threadID,
    draft: {
      owner: 'thread',
      feature: THREADS_SERVICE,
      key: tx.fingerprint(
        formatSortedJSON([wait.when.on, threadID, wait.when.match, toPlainLimits(grant)]),
      ),
      threadID,
      when: wait.when,
      grant,
      cause: caller === null ? action.cause : toLastingCause(action.cause, caller),

      // What the woken thread is for, such as a task. The wait holds through a forget of it, unless the
      // forget also ends the thread, as a forget of an open task does.
      subjects: SUBJECT_LIST.parse(JSON.parse(woken.cause)),
      windowMs: wait.windowMs ?? pickDefaultWindow(deps.waits.windowMs, wait.untilMs, tx.nowMs),
      untilMs: wait.untilMs,
    },
  };
}

// In one order, so the same limits always give the same key.
function toPlainLimits(grant: WaitGrant) {
  const ceiling = grant.ceiling;

  return {
    operations: grant.operations === null ? null : grant.operations.toSorted(),
    ceiling:
      ceiling === null ? null : { kind: ceiling.kind, withheld: ceiling.withheld.toSorted() },
    onlyUses: grant.onlyUses
      .map((limit) => formatSortedJSON([limit.type, limit.in.toSorted()]))
      .toSorted(),
  };
}

// The usual window, or the time to the end when that is shorter.
function pickDefaultWindow(windowMs: number, untilMs: number | undefined, nowMs: number): number {
  return untilMs === undefined ? windowMs : Math.min(windowMs, untilMs - nowMs);
}
