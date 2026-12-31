import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { THREADS_SERVICE } from '../constants.ts';
import { collectWithheld } from '../runs/collect-withheld.ts';
import { pickAllowed, pickColumnKind } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope, When } from '../types.ts';
import { formatSortedJSON } from './format-sorted-json.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';
import { readCallingThread } from './read-calling-thread.ts';
import { toLastingCause } from './to-lasting-cause.ts';
import type { Target, TriggerDeps, WaitDraft } from './types.ts';

export interface ThreadWait {
  readonly when: When;

  // The thread the trigger belongs to, or undefined for the one that asks.
  readonly threadID: string | undefined;

  // The one agent it wakes, or undefined for every agent there.
  readonly agentID?: string | undefined;
  readonly note?: string | undefined;
  readonly untilMs: number | undefined;
  readonly windowMs: number | undefined;
}

export type ThreadDraft =
  | {
      readonly kind: 'draft';

      // A thread that hears it, to word what it just missed.
      readonly wordingThreadID: string;
      readonly draft: WaitDraft;
    }
  | { readonly kind: 'refused'; readonly path: 'threadID' | 'agentID'; readonly reason: string };

type DraftDeps = Pick<TriggerDeps, 'getKnown' | 'operationsFor' | 'waits' | 'targets'>;

// The key is a digest of the thread, agent, news and note, so asking again finds the same trigger.
// One thread's or agent's trigger counts its limits too, so other limits change no other trigger.
export async function readThreadDraft(
  tx: ReadTx<ThreadsScope>,
  deps: DraftDeps,
  action: ActionOrigin,
  wait: ThreadWait,
): Promise<ThreadDraft> {
  const caller = await readCallingThread(tx, action.cause);

  const asked = { action, wait, caller };

  const resolved = await readTarget(tx, deps, asked);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const target = resolved.target;

  return target.kind === 'thread'
    ? readSharedDraft(tx, deps, asked, target.threadID)
    : readSingleDraft(tx, deps, asked, target);
}

interface Asked {
  readonly action: ActionOrigin;
  readonly wait: ThreadWait;
  readonly caller: ThreadRow | null;
}

function readTarget(tx: ReadTx<ThreadsScope>, deps: DraftDeps, asked: Asked) {
  const action = asked.action;
  const wait = asked.wait;
  const caller = asked.caller;

  if (deps.targets !== undefined) {
    return deps.targets.resolveTarget(tx.wired, {
      threadID: wait.threadID,
      agentID: wait.agentID,
      callerID: caller?.thread_id ?? null,
      cause: action.cause,
      actorID: action.actor.id,
      isForAsker: false,
    });
  }

  const inboxID = wait.threadID ?? caller?.thread_id;

  const found =
    inboxID === undefined
      ? ({
          kind: 'refused',
          path: 'threadID',
          reason: 'No thread asks for this trigger, so name the thread to wake.',
        } as const)
      : ({ kind: 'found', target: { kind: 'inbox', inboxID } } as const);

  return Promise.resolve(found);
}

// The trigger of a whole thread, which carries none of its setter's limits and is held by the thread
// alone. The setter's column still decides what it may set, and its limits what it reads now.
function readSharedDraft(
  tx: ReadTx<ThreadsScope>,
  deps: DraftDeps,
  asked: Asked,
  threadID: string,
): ThreadDraft {
  const action = asked.action;
  const wait = asked.wait;
  const caller = asked.caller;

  invariant(deps.targets !== undefined, 'only a distribution with shared threads names one');

  const column = caller === null ? null : deps.operationsFor(pickColumnKind(caller));

  const callerAllowed =
    caller === null ? null : pickAllowed(caller, deps.operationsFor, () => false);

  const allowed = callerAllowed?.operations ?? null;
  const thread = { type: deps.targets.threadSubjectType, id: threadID };

  return {
    kind: 'draft',
    wordingThreadID: caller?.thread_id ?? threadID,
    draft: {
      owner: 'thread',
      feature: THREADS_SERVICE,
      key: tx.fingerprint(
        formatSortedJSON([wait.when.on, 'thread', threadID, wait.when.match, wait.note ?? null]),
      ),
      threadID: null,
      target: { id: threadID, agentID: null },
      ...(wait.note === undefined ? {} : { note: wait.note }),
      setBy: action.actor.id,
      when: wait.when,
      grant: {
        kind: caller === null ? '' : pickColumnKind(caller),
        operations: allowed === null || allowed.length === column?.length ? null : allowed,
        ceiling: null,
        onlyUses: [],
      },
      ...(caller === null ? { isHeldToColumn: false as const } : {}),
      recentOnlyUses: [...action.onlyUses, ...(callerAllowed?.onlyUses ?? [])],
      cause: [thread],
      subjects: [thread],
      windowMs: wait.windowMs ?? pickDefaultWindow(deps, wait, tx.nowMs),
      untilMs: wait.untilMs,
    },
  };
}

// The usual window, or the time to the end when that is shorter. None for a trigger that wakes at
// each of its news.
function pickDefaultWindow(
  deps: Pick<DraftDeps, 'getKnown' | 'waits'>,
  wait: ThreadWait,
  nowMs: number,
): number | undefined {
  if (deps.getKnown().offers.get(wait.when.on)?.trigger.hasDefaultWindow === false) {
    return undefined;
  }

  const windowMs = deps.waits.windowMs;

  return wait.untilMs === undefined ? windowMs : Math.min(windowMs, wait.untilMs - nowMs);
}

// The trigger of one thread: an agent's inbox in a shared thread, or a thread on its own.
async function readSingleDraft(
  tx: ReadTx<ThreadsScope>,
  deps: DraftDeps,
  asked: Asked,
  target: Exclude<Target, { readonly kind: 'thread' }>,
): Promise<ThreadDraft> {
  const action = asked.action;
  const wait = asked.wait;
  const caller = asked.caller;

  const woken = await readThreadRow(tx, target.inboxID);

  if (woken?.state !== 'open') {
    return {
      kind: 'refused',
      path: 'threadID',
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

  const place =
    target.kind === 'agent' ? [target.threadID, target.agentID] : [target.inboxID, undefined];

  return {
    kind: 'draft',
    wordingThreadID: woken.thread_id,
    draft: {
      owner: 'thread',
      feature: THREADS_SERVICE,
      key: tx.fingerprint(
        formatSortedJSON([
          wait.when.on,
          ...place.filter((part) => part !== undefined),
          wait.when.match,
          ...(wait.note === undefined ? [] : [wait.note]),
          toPlainLimits(grant),
        ]),
      ),
      threadID: woken.thread_id,
      ...(target.kind === 'agent'
        ? { target: { id: target.threadID, agentID: target.agentID } }
        : {}),
      ...(wait.note === undefined ? {} : { note: wait.note }),
      setBy: action.actor.id,
      when: wait.when,
      grant,
      cause: caller === null ? action.cause : toLastingCause(action.cause, caller),

      // A wait keeps the thread's subjects so their holds also apply to the wait.
      subjects: SUBJECT_LIST.parse(JSON.parse(woken.cause)),
      windowMs: wait.windowMs ?? pickDefaultWindow(deps, wait, tx.nowMs),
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
