import type {
  ActionResult,
  AnyScope,
  ReadTx,
  SubjectRef,
  UntypedCapability,
  UseBinding,
  UseLimit,
  WiredPort,
  WorkerContext,
  WriteTx,
} from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readPast } from '../messages/read-past.ts';
import { readUnread } from '../messages/read-unread.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { AnyMessageType, RunnerOptions, Step, ThreadsScope } from '../types.ts';
import { isThreadHeld } from './is-thread-held.ts';
import { StepOverError } from './step-over-error.ts';
import type { Saying } from './write-said.ts';
import type { Taking } from './write-taken.ts';

// What tells a running step to end: its thread finished under it.
export interface RunningStep {
  readonly over: AbortController;
}

export type MakeCapability = (
  reach: readonly string[],
  cause: readonly SubjectRef[],
  onlyUses: readonly UseLimit[],
) => UntypedCapability;

export interface StepDeps {
  readonly binding: UseBinding;
  readonly options: RunnerOptions<AnyScope>;
  readonly types: ReadonlyMap<string, AnyMessageType>;
  readonly makeCapability: MakeCapability;

  // The operations in a kind's column of the capabilities table.
  readonly operationsFor: (kind: string) => readonly string[];

  // Marks messages as read, in the runner's own transaction.
  readonly take: WiredPort<[taking: Taking], void>;
  readonly say: WiredPort<[saying: Saying], string>;
}

// revoked: the thread's cause was stopped, so every step of it ends at once, and stepping it again
// this round would only end the same way.
export type StepEnd = 'ended' | 'revoked';

// Runs one step of one thread. Everything it keeps goes through commit, which checks that the thread
// has not finished and its cause was not stopped since the step began, so a step that is over keeps
// nothing, whatever it goes on to do.
export async function runStep(
  deps: StepDeps,
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
  running: RunningStep,
): Promise<StepEnd> {
  const stepping = await ctx.read((tx) => readSteppingThread(tx, threadID));

  // The thread finished, a hold came, or its cause was stopped, since it was listed.
  if (stepping.kind === 'over') {
    return stepping.end;
  }

  const thread = stepping.thread;
  const cause = collectThreadSubjects(thread);
  const capability = deps.makeCapability(deps.operationsFor(thread.kind), cause, []);

  // Set once the step finds its cause stopped, though the capability's signal may never hear of a
  // stop that came before it was made.
  let isRevoked = false;

  // Aborts once the step returns, so a runner that kept the step can do nothing more with it.
  const roundOver = new AbortController();

  const stopped = AbortSignal.any([
    ctx.signal,
    capability.stopped,
    running.over.signal,
    roundOver.signal,
  ]);

  const commit = <T>(work: (tx: WriteTx<ThreadsScope>) => Promise<T>): Promise<T> =>
    ctx.write(async (tx) => {
      const now = await readThreadRow(tx, threadID);

      if (stopped.aborted || now?.epoch !== thread.epoch) {
        throw new StepOverError(threadID);
      }

      if ((await tx.readStoppedCause(cause)) !== null) {
        isRevoked = true;
        throw new StepOverError(threadID);
      }

      return work(tx);
    });

  // Calls whose answer is still to come, until a commit keeps that the step knows so.
  const waiting = new Set<string>();

  const enterStep: Step['within'] = (wired, work) =>
    deps.binding.runPort(wired, (ftx) =>
      work({
        ...ftx,
        take: (messages) => deps.take(ftx.wired, { threadID, messages }),
        say: (said) => deps.say(ftx.wired, { threadID, sender: deps.binding.feature, said }),
      }),
    );

  const step: Step = {
    within: enterStep,
    thread: { id: threadID },
    capability: {
      actor: capability.actor,
      cause: capability.cause,
      onlyUses: capability.onlyUses,
      list: () => capability.list().filter((listing) => listing.keepsResult),
    },
    unread: () => ctx.read((tx) => readUnread(tx, threadID, deps.types)),
    readPast: (afterMessageID, limit) =>
      ctx.read((tx) => readPast(tx, { threadID, afterMessageID, limit }, deps.types)),
    act: async (key, operation, input) => {
      // The finish may have committed after the step was no longer listed as running, so only the
      // thread as it is now can say the step is still its own.
      const now = await ctx.read((tx) => readThreadRow(tx, threadID));

      if (stopped.aborted || now?.state !== 'open' || now.epoch !== thread.epoch) {
        throw new StepOverError(threadID);
      }

      // A step may run again, and a repeat could only say that the result is gone, so a thread
      // reaches no such operation, and its list leaves them out.
      if (!isResultKept(capability, operation)) {
        return { kind: 'unreachable', operation };
      }

      const result = await capability.actUnchecked(operation, input, {
        once: `${threadID}/${key}`,
      });

      if (result.kind === 'revoked') {
        isRevoked = true;
      }

      // Nothing to record: the host is going down, or the thread finished while this ran.
      if (stopped.aborted || result.kind === 'stopped' || result.kind === 'revoked') {
        throw new StepOverError(threadID);
      }

      await commit((tx) => writeHeard(tx, threadID, result));

      if (result.kind === 'asked' || result.kind === 'sending') {
        waiting.add(result.actionID);
      }

      return result;
    },
    findAction: (key, operation) => capability.findAction(operation, `${threadID}/${key}`),
    commit: async (work) => {
      const actionIDs = [...waiting];

      const kept = await commit(async (tx) => {
        if (actionIDs.length > 0) {
          await tx.append({
            kind: THREAD_KINDS.awaited,
            subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
            clear: { actionIDs },
          });
        }

        return enterStep(tx.wired, work);
      });

      for (const actionID of actionIDs) {
        waiting.delete(actionID);
      }

      return kept;
    },
    stopped,
  };

  const unreadBefore = await readWakingIDs(ctx, threadID);

  let next: { readonly nextAtMs: number } | void;

  try {
    next = await deps.options.runStep(step);

    await commit((tx) => writeStepEnded(tx, threadID, next?.nextAtMs ?? null));
  } catch (error) {
    // The thread finished or its cause was stopped under the step, and whoever did it decided what
    // comes next.
    if (error instanceof StepOverError || stopped.aborted) {
      return isRevoked || capability.stopped.aborted ? 'revoked' : 'ended';
    }

    throw error;
  } finally {
    roundOver.abort();
  }

  const unreadAfter = await readWakingIDs(ctx, threadID);

  const left = unreadBefore.filter((id) => unreadAfter.includes(id));

  // It would step again at once, for good, whatever time it asked to look again.
  if (left.length > 0) {
    throw new Error(
      `the step of ${threadID} left ${String(left.length)} waking messages unread; take them`,
    );
  }

  return 'ended';
}

type SteppingThread =
  | { readonly kind: 'open'; readonly thread: ThreadRow }
  | { readonly kind: 'over'; readonly end: StepEnd };

// The thread as the step begins, or how the step ends at once: the thread is no longer open, a hold
// came since it was listed, or its cause was stopped. The holds and stops are read again here, so
// one that committed since wins.
async function readSteppingThread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
): Promise<SteppingThread> {
  const thread = await readThreadRow(tx, threadID);

  if (thread?.state !== 'open') {
    return { kind: 'over', end: 'ended' };
  }

  if ((await tx.readStoppedCause(collectThreadSubjects(thread))) !== null) {
    return { kind: 'over', end: 'revoked' };
  }

  const holds = await tx.readHolds();

  return isThreadHeld(holds, threadID) ? { kind: 'over', end: 'ended' } : { kind: 'open', thread };
}

// Whether a repeat of the operation under the same key gives its result again. Unknown to the
// capability, it is no result at all, and the kernel answers so.
function isResultKept(capability: UntypedCapability, operation: string): boolean {
  return (
    capability.list().find((listing) => listing.operation === operation)?.keepsResult !== false
  );
}

// A repeat after a crash can return a result that a late message also tells of. The step has it now.
async function writeHeard(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  result: ActionResult,
): Promise<void> {
  if (result.kind === 'asked' || result.kind === 'sending' || !('actionID' in result)) {
    return;
  }

  const late = await tx.db
    .selectFrom('threads_messages')
    .select('message_id')
    .where('thread_id', '=', threadID)
    .where('action_id', '=', result.actionID)
    .where('state', 'in', ['held', 'unread'])
    .execute();

  for (const message of late) {
    await tx.append({
      kind: THREAD_KINDS.dropped,
      subject: { type: MESSAGE_SUBJECT_TYPE, id: message.message_id },
    });
  }
}

// The waking messages due now. One that wakes later starts no step before its time.
async function readWakingIDs(
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
): Promise<readonly string[]> {
  const rows = await ctx.read((tx) =>
    tx.db
      .selectFrom('threads_messages')
      .select('message_id')
      .where('thread_id', '=', threadID)
      .where('state', '=', 'unread')
      .where('wakes', '=', 1)
      .where('wakes_at_ms', '<=', tx.nowMs)
      .execute(),
  );

  return rows.map((row) => row.message_id);
}

// The step is over: it asks to look again then, or waits for the next message. What was held for a
// call the step never repeated reaches the thread now.
async function writeStepEnded(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  nextAtMs: number | null,
): Promise<void> {
  const thread = await readThreadRow(tx, threadID);

  // A step that took nothing and asks for nothing leaves nothing to clear.
  if (thread?.is_stepping === 0 && thread.next_at_ms === nextAtMs) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { nextAtMs },
  });
}
