import { match } from 'ts-pattern';
import type { ModelChoice } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { renderHeadsUp } from '../render/render-heads-up.ts';
import { pickIdleWakeAtMs } from '../state/pick-idle-wake-at-ms.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { writeIdleWake } from '../state/write-idle-wake.ts';
import type { LoopModel, LoopSettings } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { buildDefinitionsDigest } from './build-definitions-digest.ts';
import { collectLeftBehind } from './collect-left-behind.ts';
import { collectLoadedNames } from './collect-loaded-names.ts';
import { hasUnsentLiveResult } from './has-unsent-live-result.ts';
import { hasStartedFresh, pickCurrentTranscript } from './pick-current-transcript.ts';
import { pickKnownTurn } from './pick-known-turn.ts';
import { pickPictureLimit } from './pick-picture-limit.ts';
import { pickStartingDefinitions } from './pick-starting-definitions.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';
import type { OpenTurn, Step, StepFacts } from './pick-step.ts';
import { pickTurnRoom } from './pick-turn-room.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import { readModelRequest } from './read-model-request.ts';
import { readRecheckAtMs } from './read-recheck-at-ms.ts';
import { runChangeContext } from './run-change-context.ts';
import { runCompaction } from './run-compaction.ts';
import { runContextRead } from './run-context-read.ts';
import { runCutToolUse } from './run-cut-tool-use.ts';
import { runFreshUnread } from './run-fresh-unread.ts';
import { runModelRequest } from './run-model-request.ts';
import { runOpening } from './run-opening.ts';
import { runRenewal } from './run-renewal.ts';
import { runRestoreNews } from './run-restore-news.ts';
import { runSkippedToolUse } from './run-skipped-tool-use.ts';
import { runTaskState } from './run-task-state.ts';
import { runTooLargeEnd } from './run-too-large-end.ts';
import { runToolUse } from './run-tool-use.ts';
import { runUnreadJoin } from './run-unread-join.ts';
import type { Joined } from './run-unread-join.ts';
import { runUnreadTurn } from './run-unread-turn.ts';
import { sendModelWait } from './send-model-wait.ts';
import { sendRetryUpdate } from './send-retry-update.ts';
import type {
  Definitions,
  KnownTurn,
  LoopRuntime,
  LoopThread,
  Moved,
  StepRun,
  StepRuntime,
  WorkContext,
} from './types.ts';
import { writeAnswer } from './write-answer.ts';
import { writeLoopEvent } from './write-loop-event.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';
import { writeTurnEnd } from './write-turn-end.ts';

// The steps that send a request, or that the context window decides, wait for the thread's model.
const MODEL_STEPS: ReadonlySet<Step['kind']> = new Set(['request', 'compact', 'heads-up']);

// The steps with every tool use of the turn answered, so a message that came since can join it.
const JOINED_STEPS: ReadonlySet<Step['kind']> = new Set([
  'request',
  'open',
  'context',
  'change-context',
  'heads-up',
  'compact',
  'renew',
  'wait',
]);

// What clears up a turn that ends as it is, such as one of an earlier run.
const CLEARING_STEPS: ReadonlySet<Step['kind']> = new Set([
  'close-request',
  'end-tool-use',
  'skip-tool-use',
]);

export interface ThreadWorkEnd {
  // When the thread may next go on with no commit, or null when only a commit lets it.
  readonly nextAtMs: number | null;

  // The time belongs to a turn that isn't finished, and not to an idle wake.
  readonly isTurnOpen: boolean;

  // The open turn takes no more messages, so none has to start a step before that time.
  readonly isTurnFull: boolean;
}

// Runs one thread until it waits: for a new message, for a retry, or for the host to stop.
// Each step reads the records again, so it goes on from whatever the step before it committed.
export async function runThreadWork(
  ctx: WorkContext,
  runtime: LoopRuntime,
  thread: LoopThread,
): Promise<ThreadWorkEnd> {
  const threadStep = thread.step;

  // Whether this step has gone on with a turn, beyond clearing up one that only ended.
  let hasRunTurn = false;

  // The provider that the turn began with, once the rules refuse its place. The turn then takes the
  // model chosen now, and keeps that one.
  let refusedProvider: string | null = null;

  while (!ctx.signal.aborted) {
    const knownRecords = threadStep.knownRecords.get(thread.threadID);

    const read = await ctx.read(async (tx) => ({
      records: await readThreadRecords(tx, thread.threadID, knownRecords),
      nowMs: tx.nowMs,
    }));

    if (ctx.signal.aborted) {
      break;
    }

    if (threadStep.isLasting) {
      threadStep.knownRecords.set(thread.threadID, read.records);
    }

    const records = pickCurrentTranscript(read.records);
    const turn = collectOpenTurn(records);

    // A step ends with its turn, so whatever is unread starts a step of its own, or waits in a pause.
    if (turn === null && hasRunTurn && !threadStep.isInterrupted()) {
      return readIdleEnd(thread, read);
    }

    const last = turn?.records.findLast(
      (record) =>
        record.kind === 'request-started' ||
        (record.kind === 'cleared' && record.reason === 'model'),
    );

    const newest = last?.kind === 'request-started' ? last.choice : null;

    // A turn whose key was refused waits, so it takes whatever is chosen now.
    const isRefused = turn !== null && hasRefusedKey(turn.records);

    const begun: ModelChoice | null =
      isRefused || newest?.provider === refusedProvider ? null : newest;

    const found = turn === null ? null : await runtime.readModel(begun);
    const model = found?.kind === 'ready' ? found : null;
    const waitsFor = found === null || found.kind === 'ready' ? null : found;
    const stepRuntime = buildStepRuntime(runtime, model);
    const asked = { canLoad: model?.canLoadTools ?? true, carried: collectLoadedNames(records) };
    const readDefinitions = makeDefinitionsReader(runtime, asked, turn);

    const facts: StepFacts = {
      model: model?.model ?? null,
      provider: model?.provider ?? null,
      connectedSeq: model?.connectedSeq ?? null,
      digest:
        turn === null
          ? null
          : await readTurnDigest(ctx, turn, {
              readDefinitions,
              ownerName: runtime.ownerName,
            }),
      settings: stepRuntime.settings,
      pictureLimit: model === null ? null : stepRuntime.pictureLimit,
      hasContext: runtime.context.length > 0,
      isLasting: threadStep.isLasting,
      newMessageID: findJoinedMessageID(turn?.records ?? []),
      scopeID: thread.scopeID ?? null,
      nowMs: read.nowMs,
    };

    let step = pickStep(records, facts);

    // Compaction would consume the result before the turn could read its live body.
    if (
      step.kind === 'compact' &&
      turn !== null &&
      runtime.liveToolResults !== undefined &&
      hasUnsentLiveResult(turn.records, runtime.liveToolResults.has)
    ) {
      step = { kind: 'request', turnID: step.turnID, cutBy: null };
    }

    const run: StepRun = {
      ctx,
      runtime: stepRuntime,
      thread,
      readDefinitions,
      records,
      allRecords: read.records,
      isTurnFull: false,
    };

    const isReadingApproval =
      step.kind === 'end-tool-use' &&
      step.stop === undefined &&
      runtime.liveToolResults?.has(step.ref.name) === true;

    const isStuck =
      isReadingApproval || step.kind === 'wait' || (model === null && MODEL_STEPS.has(step.kind));

    let isTurnFull = false;

    if (turn !== null && (JOINED_STEPS.has(step.kind) || isReadingApproval)) {
      const isFresh = hasStartedFresh(turn.records);

      const joined = await runJoiningUnread(run, turn, { isFresh, isStuck });

      const isMoved = joined.kind === 'joined';

      isTurnFull = joined.kind === 'full';

      // The turn has no room for what the user sent, and still tries again at once for it.
      if (joined.kind === 'full' && joined.askedBy !== null && step.kind === 'wait') {
        step = pickStep(records, { ...facts, newMessageID: joined.askedBy });
      }

      if (isMoved && !isFresh) {
        continue;
      }

      // The user started afresh, and the turn can't go on now, so it ends for what came since.
      if (isMoved) {
        step = { kind: 'end-turn', turnID: turn.turnID, end: { outcome: 'interrupted' } };
      }
    }

    // A thread with no model may get one with no commit, even while its turn waits to retry.
    const isModelMissing = model === null && (step.kind === 'wait' || MODEL_STEPS.has(step.kind));

    // The thread may have ended while choosing the model or joining unread messages.
    if (ctx.signal.aborted) {
      break;
    }

    if (turn !== null) {
      const known = resolveKnownTurn(thread, turn);

      if (
        isModelMissing &&
        waitsFor?.kind === 'model' &&
        waitsFor.provider === null &&
        newest !== null
      ) {
        await writeLoopEvent(run, LOOP_KINDS.cleared, { clear: { reason: 'model' }, payload: {} });
      }

      sendRetryUpdate(run, known, {
        step,
        waitsFor: isModelMissing ? waitsFor : null,
      });

      // A rebuilt transcript holds none of the turn's tool uses, so it reads of none. One for another
      // model holds them all.
      if (step.kind === 'renew' && step.reason !== 'model') {
        known.isCut = false;
      }

      if (step.kind === 'request' && !known.hasLookedForRestore) {
        const hasTold = await runRestoreNews(run, turn);

        known.hasLookedForRestore = true;

        if (hasTold) {
          continue;
        }
      }

      if (step.kind === 'request' && known.isCut) {
        await runTaskState(run, turn);

        known.isCut = false;
        continue;
      }
    }

    const recheckMs = pickRecheckMs(records, read.nowMs, runtime.settings);

    if (isModelMissing) {
      return endForRecheck(ctx, recheckMs, isTurnFull);
    }

    // A turn that only ends here, such as one of an earlier run, leaves the step to what woke it.
    const isOnlyEnding =
      CLEARING_STEPS.has(step.kind) ||
      (step.kind === 'end-turn' && step.end.outcome === 'interrupted');

    hasRunTurn ||= turn !== null && !isOnlyEnding;

    const moved = await runStep({ ...run, isTurnFull }, step);

    if (moved === 'recheck') {
      return endForRecheck(ctx, recheckMs, isTurnFull);
    }

    if (typeof moved === 'object') {
      if (begun !== null) {
        refusedProvider = begun.provider;
        continue;
      }

      sendModelWait(run, moved.blockedBy);

      return endForRecheck(ctx, recheckMs, isTurnFull);
    }

    if (moved === 'wait') {
      // An interrupted step opens no turn, so the next one looks at once at what came since.
      if (step.kind !== 'wait' && threadStep.isInterrupted()) {
        return buildIdleEnd(read.nowMs);
      }

      // A turn whose key was refused is looked at each minute too, because a restart forgets which
      // turns a new key steps at once.
      return step.kind === 'wait'
        ? {
            nextAtMs: isRefused
              ? Math.min(step.untilMs, read.nowMs + runtime.settings.maxRecheckMs)
              : step.untilMs,
            isTurnOpen: true,
            isTurnFull,
          }
        : readIdleEnd(thread, read);
    }
  }

  // The work was cut short, so the thread is due now.
  return { nextAtMs: ctx.atMs, isTurnOpen: true, isTurnFull: false };
}

interface ReadThread {
  readonly records: readonly LoopRecord[];
  readonly nowMs: number;
}

// The end of a step whose turn is over. A message that a full turn left behind and that wakes nobody asks
// for the next step at once, which a pause, a hold or a stop holds as it does any other.
async function readIdleEnd(thread: LoopThread, read: ReadThread): Promise<ThreadWorkEnd> {
  const unread = await thread.step.readUnread();

  const left = collectLeftBehind(unread, pickTurnRoom(read.records).leftBeforeSeq);
  const nextAtMs = left.length > 0 ? read.nowMs : pickIdleWakeAtMs(read.records, thread.idleWake);

  return buildIdleEnd(nextAtMs);
}

// The end of a step with no turn open.
function buildIdleEnd(nextAtMs: number | null): ThreadWorkEnd {
  return { nextAtMs, isTurnOpen: false, isTurnFull: false };
}

function hasRefusedKey(turn: readonly LoopRecord[]): boolean {
  const last = turn.findLast(
    (record) => record.kind === 'request-started' || record.kind === 'request-ended',
  );

  return last?.kind === 'request-ended' && last.error === 'auth';
}

function buildStepRuntime(runtime: LoopRuntime, model: LoopModel | null): StepRuntime {
  const pictureLimit = pickPictureLimit(model?.pictures, runtime.threadPictureLimit);

  return model === null
    ? { ...runtime, model: null, pictureLimit }
    : {
        ...runtime,
        model,
        pictureLimit,
        settings: { ...runtime.settings, contextWindow: model.contextWindow },
      };
}

// Reads the prompt and tools at most once, however many parts of a step ask.
function makeDefinitionsReader(
  runtime: LoopRuntime,
  asked: Parameters<LoopRuntime['readDefinitions']>[0],
  turn: OpenTurn | null,
): () => Promise<Definitions> {
  const held: { reading: Promise<Definitions> | null } = { reading: null };
  const audience = turn?.records.find((record) => record.kind === 'input');

  return () => {
    held.reading ??= runtime.readDefinitions(asked, audience?.audienceAgentIDs);

    return held.reading;
  };
}

// The digest of the prompt and tools now, or null once the turn opened a transcript or sent a
// request, so a prompt that differs on each read opens one transcript for the turn, and no more.
async function readTurnDigest(
  ctx: WorkContext,
  turn: OpenTurn,
  parts: Pick<StepRun, 'readDefinitions'> & Pick<LoopRuntime, 'ownerName'>,
): Promise<string | null> {
  const isSettled = turn.records.some(
    (record) => record.kind === 'opened' || record.kind === 'request-started',
  );

  if (isSettled) {
    return null;
  }

  const definitions = await parts.readDefinitions();

  const starting = pickStartingDefinitions(definitions);

  return ctx.read((tx) => Promise.resolve(buildDefinitionsDigest(tx, starting)));
}

// The newest message that joined the turn after its newest request started, or null.
function findJoinedMessageID(turn: readonly LoopRecord[]): string | null {
  const startIndex = turn.findLastIndex((record) => record.kind === 'request-started');

  const joined = turn
    .slice(startIndex + 1)
    .findLast((record) => record.kind === 'input' && !record.wake);

  return joined?.kind === 'input' && !joined.wake ? joined.messageID : null;
}

interface JoinFacts {
  readonly isFresh: boolean;
  readonly isStuck: boolean;
}

// Reads what came since the turn opened, and returns whether it changes what the turn does next. A
// message for the next transcript changes nothing while the turn goes on.
async function runJoiningUnread(run: StepRun, turn: OpenTurn, facts: JoinFacts): Promise<Joined> {
  if (!facts.isFresh) {
    return runUnreadJoin(run, turn);
  }

  if (!facts.isStuck) {
    return { kind: 'none' };
  }

  const isMoved = await runFreshUnread(run);

  return { kind: isMoved ? 'joined' : 'none' };
}

// What this process knows of the open turn, from the records when it meets the turn first.
function resolveKnownTurn(thread: LoopThread, turn: OpenTurn): KnownTurn {
  const threadID = thread.threadID;
  const step = thread.step;
  const known = step.knownTurns.get(threadID);

  if (known?.turnID === turn.turnID) {
    return known;
  }

  const met = pickKnownTurn(turn.turnID, turn.records);

  step.knownTurns.set(threadID, met);

  return met;
}

// How long until the next look at a turn that waits for a model: as long as it has waited so far,
// between the shortest and the longest wait.
function pickRecheckMs(
  records: readonly LoopRecord[],
  nowMs: number,
  settings: Pick<LoopSettings, 'minRecheckMs' | 'maxRecheckMs'>,
): number {
  const waitedMs = nowMs - (records.at(-1)?.atMs ?? nowMs);

  return Math.min(Math.max(waitedMs, settings.minRecheckMs), settings.maxRecheckMs);
}

async function endForRecheck(
  ctx: WorkContext,
  recheckMs: number,
  isTurnFull: boolean,
): Promise<ThreadWorkEnd> {
  const nextAtMs = await readRecheckAtMs(ctx, recheckMs);

  return { nextAtMs, isTurnOpen: true, isTurnFull };
}

function runStep(run: StepRun, step: Step): Promise<Moved> {
  return match(step)
    .returnType<Promise<Moved>>()
    .with({ kind: 'idle' }, () => runIdle(run))
    .with({ kind: 'wait' }, () => Promise.resolve<Moved>('wait'))
    .with({ kind: 'close-request' }, async (close) => {
      await run.ctx.write(async (tx) => {
        await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.requestEnded, {
          clear: {
            turnID: close.turnID,
            requestID: close.requestID,
            purpose: close.purpose,
            outcome: 'interrupted',
            cutBy: 'restart',
          },
          payload: { detail: 'the request had no recorded end when nixie restarted' },
        });

        await writeRequestVerdict(tx, run, {
          turnID: close.turnID,
          requestID: close.requestID,
          startedAtMs: close.startedAtMs,
          startedSeq: close.startedSeq,
          sentTo: close.sentTo,
          purpose: close.purpose,
          error: null,
          cutBy: 'restart',
          usage: null,
          isFree: false,
        });
      });

      return 'continue';
    })
    .with({ kind: 'end-tool-use' }, (end) => runCutToolUse(run, end))
    .with({ kind: 'skip-tool-use' }, (skip) =>
      runSkippedToolUse(run, skip.turnID, skip.ref, skip.reason),
    )
    .with({ kind: 'tool-use' }, (use) => runToolUse(run, use.turnID, use.ref))
    .with({ kind: 'open' }, (open) => runOpening(run, open.turnID, open.reason))
    .with({ kind: 'context' }, (context) => runContextRead(run, context.turnID))
    .with({ kind: 'change-context' }, (change) => runChangeContext(run, change))
    .with({ kind: 'heads-up' }, async (headsUp) => {
      await writeLoopEvent(run, LOOP_KINDS.headsUp, {
        clear: {
          turnID: headsUp.turnID,
          tokensLeft: headsUp.tokensLeft,
          zone: run.runtime.timeZone,
        },
        payload: {
          text: renderHeadsUp(headsUp.tokensLeft),
        },
      });

      return 'continue';
    })
    .with({ kind: 'compact' }, (compact) => runCompaction(run, compact))
    .with({ kind: 'renew' }, (renew) => runRenewal(run, renew.reason))
    .with({ kind: 'request' }, (request) => runTurnRequest(run, request.turnID, request.cutBy))
    .with({ kind: 'end-turn' }, async (end) => {
      await writeTurnEnd(run, end.turnID, end.end);

      return 'continue';
    })
    .exhaustive();
}

// With no turn open, a thread that has idled past its wait gets a wake first, and the next step
// reads the records again and opens the woken turn.
async function runIdle(run: StepRun): Promise<Moved> {
  const idleWake = run.thread.idleWake;

  if (run.thread.step.isInterrupted()) {
    return 'wait';
  }

  if (idleWake === undefined) {
    return runUnreadTurn(run);
  }

  const isWoken = await run.ctx.write((tx) =>
    writeIdleWake(tx, {
      threadID: run.thread.threadID,
      idleWake,
      zone: run.runtime.timeZone,
      records: run.allRecords,
    }),
  );

  return isWoken ? 'continue' : runUnreadTurn(run);
}

async function runTurnRequest(run: StepRun, turnID: string, cutBy: string | null): Promise<Moved> {
  const known = run.thread.step.knownTurns.get(run.thread.threadID);
  const unkept = pickUnkeptAnswer(known?.unkept ?? null, run.records);

  if (known !== undefined && unkept !== null) {
    known.unkept = null;

    await writeAnswer(run, turnID, unkept, true);

    return 'continue';
  }

  const built = await readModelRequest(run, turnID);

  if (built === null) {
    return runRenewal(run, 'definitions');
  }

  const sent = await runModelRequest(run, turnID, built, { purpose: 'turn', cutBy });

  return match(sent)
    .returnType<Promise<Moved>>()
    .with({ kind: 'stopped' }, () => Promise.resolve<Moved>('recheck'))
    .with({ kind: 'refused' }, (refused) => Promise.resolve<Moved>({ blockedBy: refused.wait }))
    .with({ kind: 'too-large' }, (request) => runTooLargeEnd(run, turnID, request))
    .with({ kind: 'ended' }, () => Promise.resolve<Moved>('continue'))
    .with({ kind: 'answer' }, async (answer) => {
      await writeAnswer(run, turnID, answer, false);

      return 'continue';
    })
    .exhaustive();
}
