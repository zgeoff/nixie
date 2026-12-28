import type {
  ActionResult,
  AnyScope,
  GrantOptions,
  Reach,
  ServiceContext,
  SubjectRef,
  UntypedCapability,
  UseBinding,
  WiredPort,
  WorkerContext,
  WriteTx,
} from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readPast } from '../messages/read-past.ts';
import { readUnread } from '../messages/read-unread.ts';
import type { WakeLimit } from '../messages/write-delivery.ts';
import { readIsRestoredSince } from '../restores/read-is-restored-since.ts';
import { collectLimitedRuns, collectRunLimits } from '../runs/collect-run-limits.ts';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { writeActionCounted, writeActionSettled } from '../runs/write-action-counted.ts';
import type { ThreadsOptions } from '../service/types.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { AnyMessageType, RunnerOptions, Step, ThreadsScope } from '../types.ts';
import { pickStepScope } from './pick-step-scope.ts';
import type { StepScope } from './pick-step-scope.ts';
import { readHasUserWake } from './read-has-user-wake.ts';
import type { ReservedReply } from './reserve-reply.ts';
import { StepOverError } from './step-over-error.ts';
import type { Hearing } from './write-heard-words.ts';
import type { Saying } from './write-said.ts';
import { writeStepWoken } from './write-step-woken.ts';
import type { Taking } from './write-taken.ts';

// What tells a running step to end: its thread finished under it, or the user cut its turn short.
export interface RunningStep {
  readonly over: AbortController;
  readonly interrupt: AbortController;
}

type MakeCapability = (
  actorID: string,
  reach: readonly string[],
  cause: readonly SubjectRef[],
  options: GrantOptions,
) => UntypedCapability;

export interface StepDeps {
  readonly binding: UseBinding;
  readonly options: RunnerOptions<AnyScope>;
  readonly types: ReadonlyMap<string, AnyMessageType>;

  // How many wakes in a row threads may give each other.
  readonly wakeLimit: WakeLimit;
  readonly actorID: ThreadsOptions['actorID'];
  readonly makeCapability: MakeCapability;
  readonly openNetwork: ServiceContext['openNetwork'];

  // The names in a kind's column of the capabilities table.
  readonly operationsFor: (kind: string) => readonly string[];

  // Whether a name in a column is a trigger, which a capability can't take.
  readonly isTrigger: (name: string) => boolean;

  // Marks messages as read, in the runner's own transaction.
  readonly take: WiredPort<[taking: Taking], void>;
  readonly reserveReply: WiredPort<[threadID: string], ReservedReply>;
  readonly say: WiredPort<[saying: Saying], string>;
  readonly hear: WiredPort<[hearing: Hearing], string>;
}

// revoked: a cause of the step was stopped. held: a hold on its actor's cause keeps it from running.
// unbound: the host names no actor for it. Stepping it again this round would end the same way.
export type StepOutcome = 'ended' | 'held' | 'revoked' | 'unbound';

// Runs one step of one thread. Everything it keeps goes through commit, which checks that the thread
// has not finished, no new run has begun and its cause was not stopped since the step began, so a
// step that is over keeps nothing, whatever it goes on to do.
export async function runStep(
  deps: StepDeps,
  ctx: WorkerContext<ThreadsScope>,
  threadID: string,
  running: RunningStep,
): Promise<StepOutcome> {
  const stepping = await ctx.write((tx) => writeSteppingThread(deps, tx, threadID));

  // The thread finished, a hold came, or its cause was stopped, since it was listed.
  if (stepping.kind === 'over') {
    return stepping.end;
  }

  const thread = stepping.thread;
  const capability = stepping.capability;

  // The interrupt came while no step could hear it, such as before a restart.
  if (thread.is_interrupted === 1) {
    running.interrupt.abort();
  }

  const run = pickRun(thread);
  const limitedRuns = collectLimitedRuns(thread);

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

      // A hold keeps a thread from its next step, and never from keeping what this one did.
      const state = await tx.readCauseState(capability.cause);

      if (state.stopped !== null) {
        isRevoked = true;
        throw new StepOverError(threadID);
      }

      return work(tx);
    });

  // Calls whose answer is still to come, until a commit keeps that the step knows so.
  const waiting = new Set<string>();

  // Set once a commit has kept that the step took a message, or heard what one tells of from a repeated
  // call.
  let hasTaken = false;

  // How much of the log the step had seen when it last looked at what is unread.
  let readToSeq = 0;

  const enterStep: Step['within'] = (wired, work) =>
    deps.binding.runPort(wired, (ftx) =>
      work({
        ...ftx,
        take: async (messages) => {
          await deps.take(ftx.wired, { threadID, messages });

          if (messages.length > 0) {
            ftx.afterCommit(() => {
              hasTaken = true;
            });
          }
        },
        reserveReply: () => deps.reserveReply(ftx.wired, threadID),
        say: (said, reservation) =>
          deps.say(ftx.wired, { threadID, sender: deps.binding.feature, said, reservation }),
        hear: (heard) => deps.hear(ftx.wired, { threadID, sender: deps.binding.feature, heard }),
      }),
    );

  const opened = await deps.openNetwork({
    feature: deps.binding.feature,
    work: `${deps.binding.feature}.step`,
    reaches: await readReaches(deps, ctx),

    // A step starts only when its runner may run now.
    runsWhileHeld: true,
    signal: stopped,
  });

  const step: Step = {
    network: opened.network,
    within: enterStep,
    thread: { id: threadID, run, openedAtMs: thread.opened_at_ms },
    capability: {
      actor: capability.actor,
      cause: capability.cause,
      onlyUses: capability.onlyUses,
      listOffered: async (wired) => {
        const offered = await capability.listOffered(wired);

        return offered.filter((listing) => listing.keepsResult);
      },
      findListing: (name) => {
        const found = capability.findListing(name);

        return found?.keepsResult === true ? found : null;
      },
    },
    unread: () =>
      ctx.read(async (tx) => {
        readToSeq = await tx.readHeadSeq();

        return readUnread(tx, { threadID, wakeLimit: deps.wakeLimit }, deps.types);
      }),
    readPast: (afterMessageID, limit) =>
      ctx.read((tx) => readPast(tx, { threadID, afterMessageID, limit }, deps.types)),
    act: async (key, operation, input, options = {}) => {
      // The finish may have committed after the step was no longer listed as running, so only the
      // thread as it is now can say the step is still its own.
      const now = await ctx.read((tx) => readThreadRow(tx, threadID));

      if (stopped.aborted || now?.state !== 'open' || now.epoch !== thread.epoch) {
        throw new StepOverError(threadID);
      }

      // A step may run again, and a repeat could only say that the result is gone, so a thread
      // reaches no such operation, and its list leaves them out.
      if (!capability.isResultKept(operation)) {
        return { kind: 'unreachable', operation };
      }

      const once = `${threadID}/${key}`;
      const limits = collectRunLimits(limitedRuns, operation);
      const counting = { threadID, operation, once, limits };
      let hasBegun = false;

      if (limits.length > 0) {
        const earlier = await capability.findAction(operation, once);

        hasBegun = earlier !== null;

        const over = await commit((tx) => writeActionCounted(tx, counting, earlier !== null));

        if (over !== null) {
          return over;
        }
      }

      const result = await capability.actByName(operation, input, { once, ...options });

      if (result.kind === 'revoked') {
        isRevoked = true;
      }

      const isCalledOff = result.kind === 'stopped' && options.signal?.aborted === true;

      // Whoever called it off may have ended the step already, and its place is settled all the same.
      if (isCalledOff) {
        await ctx.write((tx) => writeActionSettled(tx, counting, { result, hasBegun }));
      }

      // Nothing to record: the host is going down, or the thread finished while this ran.
      const isStopped = result.kind === 'stopped' && !isCalledOff;

      if (stopped.aborted || isStopped || result.kind === 'revoked') {
        throw new StepOverError(threadID);
      }

      const hasHeard = await commit(async (tx) => {
        await writeActionSettled(tx, counting, { result, hasBegun });

        return writeHeard(tx, threadID, result);
      });

      hasTaken ||= hasHeard;

      if (result.kind === 'asked' || result.kind === 'sending') {
        waiting.add(result.actionID);
      }

      return result;
    },
    findAction: (key, operation) => capability.findAction(operation, `${threadID}/${key}`),
    mayHaveActed: async (key, operation, askedSeq) => {
      if (!capability.mayReachOutside(operation)) {
        return false;
      }

      const isRestored = await ctx.read((tx) => readIsRestoredSince(tx, askedSeq));

      return isRestored && (await capability.findAction(operation, `${threadID}/${key}`)) === null;
    },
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
    interrupted: AbortSignal.any([running.interrupt.signal, roundOver.signal]),
  };

  const unreadBefore = await readWakingIDs(ctx, threadID);

  let heardInterrupt = false;
  let hasFinishedTurn = false;
  let isTurnFull = false;

  try {
    const next = await deps.options.runStep(step);

    heardInterrupt = running.interrupt.signal.aborted;

    const nextAtMs = next?.nextAtMs ?? null;
    const isTurnOpen = next?.isTurnOpen === true;

    isTurnFull = isTurnOpen && next.isTurnFull === true;

    await commit(async (tx) => {
      // The user may have asked for a try since the step last looked, and then the next step starts now.
      const isWaiting = isTurnFull && !(await readHasUserWake(tx, threadID, readToSeq));

      await writeStepEnded(tx, threadID, {
        nextAtMs,
        isTurnOpen,
        isTurnFull: isWaiting,
        heardInterrupt,
      });
    });

    // The step went on with what an earlier one left. The next one has nothing of the kind to finish.
    hasFinishedTurn = (thread.is_stepping === 1 || thread.is_turn_open === 1) && !isTurnOpen;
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

  // What an interrupted step leaves wakes the next step, which hears an interrupt of its own.
  if (heardInterrupt) {
    return 'ended';
  }

  const unreadAfter = await readWakingIDs(ctx, threadID);

  const left = unreadBefore.filter((id) => unreadAfter.includes(id));

  // What a step leaves beside a message it took wakes the next step at once, and so does what it leaves
  // once it finished an earlier turn. A full turn leaves them until it ends. Any other step that took
  // none would step again for good.
  const isStuck = left.length > 0 && !hasTaken && !hasFinishedTurn && !isTurnFull;

  if (isStuck) {
    throw new Error(
      `the step of ${threadID} left ${String(left.length)} waking messages unread; take them`,
    );
  }

  return 'ended';
}

type SteppingThread =
  | {
      readonly kind: 'open';
      readonly thread: ThreadRow;
      readonly capability: UntypedCapability;
    }
  | { readonly kind: 'over'; readonly end: StepOutcome };

// The thread as the step begins, or how the step ends at once, such as for no bound actor. Holds and
// stops are read again here, so one that committed since the listing wins. A thread with no run lets
// its feature begin one first.
async function writeSteppingThread(
  deps: StepDeps,
  tx: WriteTx<ThreadsScope>,
  threadID: string,
): Promise<SteppingThread> {
  const thread = await readThreadRow(tx, threadID);

  if (thread?.state !== 'open') {
    return { kind: 'over', end: 'ended' };
  }

  const before = await readCauseScope(deps, tx, collectThreadSubjects(thread));

  if (before === 'revoked' || (before === 'none' && thread.is_interrupted === 0)) {
    return { kind: 'over', end: before === 'revoked' ? 'revoked' : 'ended' };
  }

  // A held thread steps only to end the turn that was interrupted, so it begins no run.
  const stepping = before === 'none' ? thread : await writeWokenRun(deps, tx, thread);

  if (stepping?.state !== 'open') {
    return { kind: 'over', end: 'ended' };
  }

  // The feature may have begun a run and held or stopped it in the same transaction. The run it
  // began stays, and the thread steps once that run is free.
  if (stepping.run_id !== thread.run_id) {
    const after = await readCauseScope(deps, tx, collectThreadSubjects(stepping));

    if (after === 'revoked' || after === 'none') {
      return { kind: 'over', end: after === 'revoked' ? 'revoked' : 'ended' };
    }
  }

  const cause = collectThreadSubjects(stepping);

  const actorID =
    typeof deps.actorID === 'string' ? deps.actorID : await deps.actorID(tx.wired, threadID, cause);

  if (actorID === null) {
    return { kind: 'over', end: 'unbound' };
  }

  const allowed = pickAllowed(stepping, deps.operationsFor, deps.isTrigger);

  const capability = deps.makeCapability(actorID, allowed.operations, cause, {
    onlyUses: allowed.onlyUses,
    run: pickRun(stepping),
  });

  // The capability adds the actor's lifetime to the cause, and its signal may never hear of a stop
  // that came before it was made. So its whole cause is read before anything runs.
  const granted = await readCauseScope(deps, tx, capability.cause);

  if (granted === 'revoked') {
    return { kind: 'over', end: 'revoked' };
  }

  if (granted === 'none' && stepping.is_interrupted === 0) {
    return { kind: 'over', end: 'held' };
  }

  await writeStepWoken(tx, stepping);

  return { kind: 'open', thread: stepping, capability };
}

// What may start a step of the thread, or revoked once its cause was stopped.
async function readCauseScope(
  deps: StepDeps,
  tx: WriteTx<ThreadsScope>,
  cause: readonly SubjectRef[],
): Promise<StepScope | 'revoked'> {
  const state = await tx.readCauseState(cause);

  if (state.stopped !== null) {
    return 'revoked';
  }

  return pickStepScope(state.held, deps.options.runsWhileHeld);
}

// The thread once its feature has had the chance to begin a run for what woke it, or null when the
// feature left the thread no more.
async function writeWokenRun(
  deps: StepDeps,
  tx: WriteTx<ThreadsScope>,
  thread: ThreadRow,
): Promise<ThreadRow | null> {
  const onWoken = deps.options.onWoken;

  if (thread.run_id !== null || onWoken === undefined) {
    return thread;
  }

  const isOnlyTidying = await readIsOnlyTidying(tx, thread);

  if (isOnlyTidying) {
    return thread;
  }

  await deps.binding.runPort(tx.wired, (ftx) => onWoken(ftx, thread.thread_id));

  return readThreadRow(tx, thread.thread_id);
}

// The step tidies up after a stop and nothing else woke it, so it begins no run. A message beside
// the stop lets the feature decide. A step cut once it took runStopped runs again the same way.
async function readIsOnlyTidying(tx: WriteTx<ThreadsScope>, thread: ThreadRow): Promise<boolean> {
  const due = await tx.db
    .selectFrom('threads_messages')
    .select('type')
    .where('thread_id', '=', thread.thread_id)
    .where('state', '=', 'unread')
    .where('wakes', '=', 1)
    .where('wakes_at_ms', '<=', tx.nowMs)
    .execute();

  const wokenBy = [
    ...(thread.woken_by === null ? [] : [thread.woken_by]),
    ...due.map((message) => message.type),
  ];

  return wokenBy.length > 0 && wokenBy.every((type) => type === 'threads.runStopped');
}

function pickRun(thread: ThreadRow): SubjectRef | null {
  return thread.run_type === null || thread.run_id === null
    ? null
    : { type: thread.run_type, id: thread.run_id };
}

function readReaches(deps: StepDeps, ctx: WorkerContext<ThreadsScope>): Promise<readonly Reach[]> {
  const reaches = deps.options.reaches;

  return reaches === undefined
    ? Promise.resolve([])
    : ctx.read(async (tx) => {
        const named = await reaches(deps.binding.enterRead(tx.wired));

        return named;
      });
}

// A repeat after a crash can return a result that a late message also tells of. The step has it now.
// Returns whether such a message was there to wake the step.
async function writeHeard(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  result: ActionResult,
): Promise<boolean> {
  if (result.kind === 'asked' || result.kind === 'sending' || !('actionID' in result)) {
    return false;
  }

  const late = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'state'])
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

  return late.some((message) => message.state === 'unread');
}

// The messages due now that may wake a step. One that wakes later starts no step before its time.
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

interface StepEnded {
  readonly nextAtMs: number | null;

  // The time belongs to a turn that isn't finished.
  readonly isTurnOpen: boolean;

  // The open turn takes no more messages.
  readonly isTurnFull: boolean;

  // false leaves an interrupt that committed as the step ended for the thread's next step.
  readonly heardInterrupt: boolean;
}

// The step is over: it asks to look again then, or waits for the next message. What was held for a
// call the step never repeated reaches the thread now.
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
    thread.next_at_ms === ended.nextAtMs &&
    thread.is_turn_open === (ended.isTurnOpen ? 1 : 0) &&
    thread.is_turn_full === (ended.isTurnFull ? 1 : 0)
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      nextAtMs: ended.nextAtMs,
      heardInterrupt: ended.heardInterrupt,
      isTurnOpen: ended.isTurnOpen,
      ...(ended.isTurnFull ? { isTurnFull: true } : {}),
    },
  });
}
