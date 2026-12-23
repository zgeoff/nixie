import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type {
  AnswerMessage,
  FailureKind,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ModelUsage,
} from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { RequestPurpose } from '../state/types.ts';
import type { LoopModel, LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

export type AnswerEvent = Extract<ModelEvent, { kind: 'answer' }>;

export type SentRequest =
  | {
      readonly kind: 'answer';
      readonly requestID: string;
      readonly startedAtMs: number;
      readonly event: AnswerEvent;
    }
  | { readonly kind: 'ended' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'stale' }

  // The rules refuse the place the model is at, so nothing was sent and no request began.
  | { readonly kind: 'refused' };

// What the request's start records: why it is sent, and the message that cut a wait before it.
export interface RequestStart {
  readonly purpose: RequestPurpose;
  readonly cutBy: string | null;
}

// Stores the request's start, streams the answer outside any transaction, and stores how it ended
// unless it answered. A stop of the host writes nothing more: the next start finds the open
// request and ends it there.
export async function runModelRequest(
  run: StepRun,
  turnID: string,
  request: ModelRequest,
  start: RequestStart,
): Promise<SentRequest> {
  const sent = await runUntilInterrupted(run, turnID, (interrupted) =>
    runUncutRequest(run, { turnID, request, start, interrupted }),
  );

  return sent ?? { kind: 'ended' };
}

interface UncutRequest {
  readonly turnID: string;
  readonly request: ModelRequest;
  readonly start: RequestStart;
  readonly interrupted: AbortSignal;
}

async function runUncutRequest(run: StepRun, sending: UncutRequest): Promise<SentRequest> {
  const model = run.runtime.model;

  invariant(model !== null, 'a request step runs only once the thread has a model');

  const signal = AbortSignal.any([run.ctx.signal, sending.interrupted]);

  const opened = await model.openProvider(signal);

  if (opened.kind === 'refused') {
    return opened;
  }

  try {
    return await runOpenedRequest(run, sending, { model, provider: opened.provider, signal });
  } finally {
    opened.close();
  }
}

interface RequestRoute {
  readonly model: LoopModel;
  readonly provider: ModelProvider;
  readonly signal: AbortSignal;
}

async function runOpenedRequest(
  run: StepRun,
  sending: UncutRequest,
  route: RequestRoute,
): Promise<SentRequest> {
  const turnID = sending.turnID;
  const start = sending.start;
  const interrupted = sending.interrupted;
  const threadID = run.thread.threadID;
  const model = route.model;

  const started = await run.ctx.write(async (tx) => {
    if (model.isCurrent !== undefined && !(await model.isCurrent(tx.wired))) {
      return { kind: 'stale' } as const;
    }

    const isErased = await probeErased(tx, run);

    if (isErased) {
      return { kind: 'ended' } as const;
    }

    const id = tx.newID();

    await appendLoopEvent(tx, threadID, LOOP_KINDS.requestStarted, {
      clear: {
        turnID,
        requestID: id,
        purpose: start.purpose,
        contextWindow: model.contextWindow,
        ...(start.cutBy === null ? {} : { cutBy: start.cutBy }),
      },
      payload: {},
    });

    return { kind: 'started', requestID: id, startedAtMs: tx.nowMs } as const;
  });

  if (started.kind !== 'started') {
    return started;
  }

  const requestID = started.requestID;

  const key = {
    turnID,
    requestID,
    purpose: start.purpose,
    startedAtMs: started.startedAtMs,
    cacheKey: sending.request.cacheKey,
  };

  const ended = await readStream(run, {
    provider: route.provider,
    turnID,
    purpose: start.purpose,
    request: sending.request,
    signal: route.signal,
  });

  if (run.ctx.signal.aborted) {
    return { kind: 'stopped' };
  }

  if (interrupted.aborted) {
    await writeRequestEnd(run, {
      ...key,
      outcome: 'interrupted',
      error: null,
      detail: 'interrupted',
      usage: ended.usage,
      source: ended.source,
    });

    return { kind: 'ended' };
  }

  if (ended.event.kind === 'answer') {
    return { kind: 'answer', requestID, startedAtMs: started.startedAtMs, event: ended.event };
  }

  await writeRequestEnd(run, {
    ...key,
    outcome: 'failed',
    error: ended.event.error,
    detail: ended.event.detail,
    usage: ended.usage,
    source: ended.source,
  });

  return { kind: 'ended' };
}

// Whether a record has lost its words since the step read it, so the request must be built again.
async function probeErased(tx: ReadTx<LoopScope>, run: StepRun): Promise<boolean> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .select('event_id')
    .where('thread_id', '=', run.thread.threadID)
    .where('erased', '=', 1)
    .execute();

  const erased = new Set(rows.map((row) => row.event_id));

  return run.records.some((record) => !record.erased && erased.has(record.eventID));
}

interface StreamPlan {
  readonly provider: ModelProvider;
  readonly turnID: string;
  readonly purpose: RequestPurpose;
  readonly request: ModelRequest;
  readonly signal: AbortSignal;
}

interface StreamEnd {
  readonly event: Extract<ModelEvent, { kind: 'answer' | 'failed' }>;
  readonly usage: ModelUsage | null;
  readonly source: AnswerMessage['source'] | null;
}

async function readStream(run: StepRun, plan: StreamPlan): Promise<StreamEnd> {
  const threadID = run.thread.threadID;

  try {
    for await (const event of plan.provider.stream(plan.request, plan.signal)) {
      if (event.kind === 'text-delta' && plan.purpose === 'turn') {
        sendUpdate(run.runtime, {
          kind: 'text-delta',
          threadID,
          turnID: plan.turnID,
          text: event.text,
        });
      }

      if (event.kind === 'answer') {
        return { event, usage: event.usage ?? null, source: event.message.source };
      }

      if (event.kind === 'failed') {
        return { event, usage: event.usage ?? null, source: event.source ?? null };
      }
    }

    return {
      event: { kind: 'failed', error: 'unknown', detail: 'the model stream ended with no answer' },
      usage: null,
      source: null,
    };
  } catch (error) {
    return {
      event: {
        kind: 'failed',
        error: 'unknown',
        detail: `the model stream failed: ${error instanceof Error ? error.message : String(error)}`,
      },
      usage: null,
      source: null,
    };
  }
}

interface RequestEnd {
  readonly turnID: string;
  readonly requestID: string;
  readonly purpose: RequestPurpose;
  readonly startedAtMs: number;
  readonly cacheKey: string;
  readonly outcome: 'failed' | 'interrupted';
  readonly error: FailureKind | null;
  readonly detail: string;
  readonly usage: ModelUsage | null;
  readonly source: AnswerMessage['source'] | null;
}

async function writeRequestEnd(run: StepRun, end: RequestEnd): Promise<void> {
  const isGivenUp = isSandboxFailure(end.error);

  await run.ctx.write(async (tx) => {
    if (isGivenUp) {
      await run.runtime.guests.giveUp(tx.wired, end.cacheKey);
    }

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.requestEnded, {
      clear: {
        turnID: end.turnID,
        requestID: end.requestID,
        purpose: end.purpose,
        outcome: end.outcome,
        ...(end.error === null ? {} : { error: end.error }),
        ...(end.usage === null ? {} : { usage: { ...end.usage } }),
      },
      payload: { detail: end.detail },
    });

    await writeRequestVerdict(tx, run, {
      turnID: end.turnID,
      requestID: end.requestID,
      startedAtMs: end.startedAtMs,
      purpose: end.purpose,
      isAnswered: false,
      usage: end.usage,
      source: end.source,
    });
  });

  if (isGivenUp) {
    await run.runtime.guests.close();
  }
}
