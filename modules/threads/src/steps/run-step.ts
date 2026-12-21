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

// Runs one step of one thread. Everything it keeps goes through commit, which checks that the thread
// has not finished since the step began, so a step that is over keeps nothing, whatever it goes on to
// do.
export async function runStep(
  deps: StepDeps,
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
  running: RunningStep,
): Promise<void> {
  const thread = await ctx.read((tx) => readSteppingThread(tx, threadID));

  // The thread finished, or a hold came, since it was listed.
  if (thread === null) {
    return;
  }

  const capability = deps.makeCapability(
    deps.operationsFor(thread.kind),
    collectThreadSubjects(thread),
    [],
  );

  const stopped = AbortSignal.any([ctx.signal, capability.stopped, running.over.signal]);

  const commit = <T>(work: (tx: WriteTx<ThreadsScope>) => Promise<T>): Promise<T> =>
    ctx.write(async (tx) => {
      const now = await readThreadRow(tx, threadID);

      if (now?.epoch !== thread.epoch) {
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
    capability,
    unread: () => ctx.read((tx) => readUnread(tx, threadID, deps.types)),
    readPast: (afterMessageID, limit) =>
      ctx.read((tx) => readPast(tx, { threadID, afterMessageID, limit }, deps.types)),
    act: async (key, operation, input) => {
      const result = await capability.actUnchecked(operation, input, {
        once: `${threadID}/${key}`,
      });

      // Nothing to record: the host is going down, or the thread finished while this ran.
      if (stopped.aborted || result.kind === 'stopped' || result.kind === 'revoked') {
        throw new StepOverError(threadID);
      }

      await writeHeard(ctx, threadID, result);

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
    // The thread finished under the step, and whoever finished it decided what comes next.
    if (error instanceof StepOverError || stopped.aborted) {
      return;
    }

    throw error;
  }

  const unreadAfter = await readWakingIDs(ctx, threadID);

  const left = unreadBefore.filter((id) => unreadAfter.includes(id));

  // It would step again at once, for good.
  if (left.length > 0 && next === undefined) {
    throw new Error(
      `the step of ${threadID} left ${String(left.length)} waking messages unread; take them`,
    );
  }
}

// The thread as the step begins, or null when it is no longer open or a hold came since it was
// listed. The holds are read again here, so one that committed since wins.
async function readSteppingThread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
): Promise<ThreadRow | null> {
  const thread = await readThreadRow(tx, threadID);

  if (thread?.state !== 'open') {
    return null;
  }

  const holds = await tx.readHolds();

  return isThreadHeld(holds, threadID) ? null : thread;
}

// A repeat after a crash can return a result that a late message also tells of. The step has it now.
async function writeHeard(
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
  result: ActionResult,
): Promise<void> {
  if (result.kind === 'asked' || result.kind === 'sending' || !('actionID' in result)) {
    return;
  }

  const actionID = result.actionID;

  const late = await ctx.read((tx) =>
    tx.db
      .selectFrom('threads_messages')
      .select('message_id')
      .where('thread_id', '=', threadID)
      .where('action_id', '=', actionID)
      .where('state', 'in', ['held', 'unread'])
      .execute(),
  );

  if (late.length === 0) {
    return;
  }

  await ctx.write(async (tx) => {
    for (const message of late) {
      await tx.append({
        kind: THREAD_KINDS.dropped,
        subject: { type: MESSAGE_SUBJECT_TYPE, id: message.message_id },
      });
    }
  });
}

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
