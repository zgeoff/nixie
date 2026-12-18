import type {
  FailureKind,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ModelUsage,
} from '@heynixie/agent';
import invariant from 'tiny-invariant';
import { LOOP_KINDS } from '../constants.ts';
import { writeRequestCopy } from '../copies/write-request-copy.ts';
import type { CopiedRequest } from '../copies/write-request-copy.ts';
import type { RequestPurpose } from '../state/types.ts';
import type { LoopModel } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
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
  | { readonly kind: 'stale' };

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
  const threadID = run.thread.threadID;
  const model = run.runtime.model;

  invariant(model !== null, 'a request step runs only once the thread has a model');

  const started = await run.ctx.write(async (tx) => {
    if (model.isCurrent !== undefined && !(await model.isCurrent(tx.wired))) {
      return null;
    }

    const id = tx.newID();

    await appendLoopEvent(tx, threadID, LOOP_KINDS.requestStarted, {
      clear: {
        turnID,
        requestID: id,
        purpose: start.purpose,
        ...(start.cutBy === null ? {} : { cutBy: start.cutBy }),
      },
      payload: {},
    });

    return { requestID: id, startedAtMs: tx.nowMs };
  });

  if (started === null) {
    return { kind: 'stale' };
  }

  const requestID = started.requestID;

  const key = {
    turnID,
    requestID,
    purpose: start.purpose,
    startedAtMs: started.startedAtMs,
  };

  const interrupt = new AbortController();

  const signal = AbortSignal.any([run.ctx.signal, interrupt.signal]);

  run.runtime.active.set(threadID, interrupt);

  try {
    const ended = await readStream(run, {
      provider: makeProvider(run, model, { turnID, requestID }),
      turnID,
      purpose: start.purpose,
      request,
      signal,
    });

    if (run.ctx.signal.aborted) {
      return { kind: 'stopped' };
    }

    if (interrupt.signal.aborted) {
      await writeRequestEnd(run, {
        ...key,
        outcome: 'interrupted',
        error: null,
        detail: 'interrupted',
        usage: ended.usage,
      });

      return { kind: 'ended' };
    }

    if (ended.event.kind === 'answer') {
      return { kind: 'answer', requestID, startedAtMs: started.startedAtMs, event: ended.event };
    }

    // The model went away as the request left, such as a sign-in that its provider ended. Nothing can
    // answer until it is back, so this counts as no failure, and the turn waits with no more tries.
    const isGone = (await run.runtime.modelFor(run.thread)) === null;

    await writeRequestEnd(run, {
      ...key,
      outcome: isGone ? 'interrupted' : 'failed',
      error: isGone ? null : ended.event.error,
      detail: ended.event.detail,
      usage: ended.usage,
    });

    return { kind: 'ended' };
  } finally {
    run.runtime.active.delete(threadID);
  }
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

      if (event.kind === 'answer' || event.kind === 'failed') {
        return { event, usage: event.usage ?? null };
      }
    }

    return {
      event: { kind: 'failed', error: 'unknown', detail: 'the model stream ended with no answer' },
      usage: null,
    };
  } catch (error) {
    return {
      event: {
        kind: 'failed',
        error: 'unknown',
        detail: `the model stream failed: ${error instanceof Error ? error.message : String(error)}`,
      },
      usage: null,
    };
  }
}

// A copy that can't be kept never holds up the request.
function makeProvider(
  run: StepRun,
  model: LoopModel,
  sent: Omit<CopiedRequest, 'body'>,
): ModelProvider {
  const files = run.runtime.copies;

  return files === undefined || model.copying === undefined
    ? model.provider
    : model.copying(async (body) => {
        const copied = writeRequestCopy(run, files, { ...sent, body });

        await Promise.allSettled([copied]);
      });
}

interface RequestEnd {
  readonly turnID: string;
  readonly requestID: string;
  readonly purpose: RequestPurpose;
  readonly startedAtMs: number;
  readonly outcome: 'failed' | 'interrupted';
  readonly error: FailureKind | null;
  readonly detail: string;
  readonly usage: ModelUsage | null;
}

async function writeRequestEnd(run: StepRun, end: RequestEnd): Promise<void> {
  await run.ctx.write(async (tx) => {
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
      source: null,
    });
  });
}
