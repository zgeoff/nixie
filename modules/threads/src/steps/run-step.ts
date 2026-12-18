import type {
  ActionResult,
  AnyScope,
  UseBinding,
  WiredPort,
  WorkerContext,
  WriteTx,
} from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readPast, readUnread } from '../messages/read-unread.ts';
import type { Saying } from '../record/write-said.ts';
import { pickReach } from '../runs/pick-reach.ts';
import type { OperationsFor } from '../runs/pick-reach.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type {
  AnyMessageType,
  MakeCapability,
  RunnerOptions,
  Step,
  ThreadsScope,
} from '../types.ts';
import { StepOverError } from './step-over-error.ts';
import type { Taking } from './write-taken.ts';

// What tells a running step to end: its run ended under it, or the user cut its turn short.
export interface RunningStep {
  readonly over: AbortController;
  readonly interrupt: AbortController;
}

export interface StepDeps {
  readonly binding: UseBinding;
  readonly options: RunnerOptions<AnyScope>;
  readonly types: ReadonlyMap<string, AnyMessageType>;
  readonly makeCapability: MakeCapability;

  // Marks messages as read, in the runner's own transaction.
  readonly take: WiredPort<[taking: Taking], number | null>;
  readonly say: WiredPort<[saying: Saying], string>;

  readonly operationsFor: OperationsFor;
}

// Runs one step of one thread. Everything it keeps goes through commit, which checks that the run it
// began under still stands, so a step that is over keeps nothing, whatever it goes on to do.
export async function runStep(
  deps: StepDeps,
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
  running: RunningStep,
): Promise<void> {
  const thread = await ctx.write((tx) => writeWoken(deps, tx, threadID));

  // The thread ended, or began to rest, since it was listed.
  if (thread === null) {
    return;
  }

  // The interrupt came while no step could hear it, such as before a restart.
  if (thread.is_interrupted === 1) {
    running.interrupt.abort();
  }

  const run =
    thread.run_type === null || thread.run_id === null
      ? null
      : { type: thread.run_type, id: thread.run_id };

  const reach = pickReach(thread, deps.operationsFor);

  const capability = deps.makeCapability(
    reach.operations,
    collectThreadSubjects(thread),
    reach.onlyUses,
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

  // A step answers the lowest count among what woke it, so a message from the user starts afresh.
  let exchange: number | null = null;

  // Calls whose answer is still to come, until a commit keeps that the step knows so.
  const waiting = new Set<string>();

  const enterStep: Step['within'] = (wired, work) =>
    deps.binding.runPort(wired, (ftx) =>
      work({
        ...ftx,
        take: async (messages) => {
          exchange = await deps.take(ftx.wired, {
            threadID,
            messages,
            exchange,
            before: thread.exchange,
          });
        },
        say: (said) => deps.say(ftx.wired, { threadID, sender: deps.binding.feature, said }),
      }),
    );

  const step: Step = {
    within: enterStep,
    thread: { id: threadID, run },
    capability,
    unread: () => ctx.read((tx) => readUnread(tx, threadID, deps.types)),
    readPast: (afterMessageID, limit) =>
      ctx.read((tx) => readPast(tx, { threadID, afterMessageID, limit }, deps.types)),
    act: async (key, operation, input) => {
      const result = await capability.actUnchecked(operation, input, {
        once: `${threadID}/${key}`,
      });

      // Nothing to record: the host is going down, or the run was called off while this ran.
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
    interrupted: running.interrupt.signal,
  };

  const unreadBefore = await readWakingIDs(ctx, threadID);

  let next: { readonly nextAtMs: number } | void;

  try {
    next = await deps.options.step(step);

    await commit((tx) =>
      writeStepEnded(tx, threadID, {
        nextAtMs: next?.nextAtMs ?? null,
        heardInterrupt: running.interrupt.signal.aborted,
      }),
    );
  } catch (error) {
    // The run ended under the step, and whoever ended it decided what comes next.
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

// Lets the feature begin a run for work that arrived between runs, then reads the thread as it is.
async function writeWoken(
  deps: StepDeps,
  tx: WriteTx<ThreadsScope>,
  threadID: string,
): Promise<ThreadRow | null> {
  const thread = await readThreadRow(tx, threadID);

  if (thread?.state !== 'open') {
    return null;
  }

  // Read again where the step begins, so a hold that committed since it was listed wins.
  const holds = await tx.readHolds(collectThreadSubjects(thread));

  if (holds.length > 0) {
    return null;
  }

  const woken = deps.options.woken;

  if (thread.run_id !== null || woken === undefined) {
    return thread;
  }

  await deps.binding.runPort(tx.wired, (ftx) => woken(ftx, threadID));

  const begun = await readThreadRow(tx, threadID);

  return begun?.state === 'open' ? begun : null;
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

  const readLate = () =>
    ctx.read((tx) =>
      tx.db
        .selectFrom('threads_messages')
        .select('message_id')
        .where('thread_id', '=', threadID)
        .where('action_id', '=', actionID)
        .where('state', 'in', ['held', 'unread'])
        .execute(),
    );

  const late = await readLate();

  if (late.length === 0) {
    return;
  }

  await ctx.write(async (tx) => {
    for (const message of late) {
      await tx.append({
        kind: THREAD_KINDS.dropped,
        subject: { type: 'threads.message', id: message.message_id },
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

interface StepEnded {
  readonly nextAtMs: number | null;

  // false leaves an interrupt that committed as the step ended for the thread's next step.
  readonly heardInterrupt: boolean;
}

async function writeStepEnded(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  ended: StepEnded,
): Promise<void> {
  const thread = await readThreadRow(tx, threadID);

  // A step that took nothing and asks for nothing leaves nothing to clear.
  if (
    thread?.is_stepping === 0 &&
    thread.is_interrupted === 0 &&
    thread.next_at_ms === ended.nextAtMs
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { ...ended },
  });
}
