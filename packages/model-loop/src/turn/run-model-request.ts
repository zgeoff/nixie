import { LOOP_KINDS } from '../constants.ts';
import type { RequestPurpose } from '../state/types.ts';
import type { FailureKind, ModelEvent, ModelRequest, ModelUsage } from '../types.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

export type AnswerEvent = Extract<ModelEvent, { kind: 'answer' }>;

export type SentRequest =
  | { readonly kind: 'answer'; readonly requestID: string; readonly event: AnswerEvent }
  | { readonly kind: 'ended'; readonly isRetry: boolean }
  | { readonly kind: 'stopped' };

const RETRY_FAILURES: ReadonlySet<FailureKind> = new Set([
  'rate_limit',
  'overloaded',
  'server_error',
  'unknown',
]);

// Stores the request's start, streams the answer, and stores how it ended unless it answered. A
// stop of core writes nothing more: the next start finds the open request and ends it there.
export async function runModelRequest(
  run: StepRun,
  turnID: string,
  purpose: RequestPurpose,
  request: ModelRequest,
): Promise<SentRequest> {
  const requestID = crypto.randomUUID();
  const threadID = run.thread.threadID;
  const key = { turnID, requestID, purpose };

  writeLoopEvent(run, LOOP_KINDS.requestStarted, { open: { ...key }, payload: {} });

  const interrupt = new AbortController();

  const signal = AbortSignal.any([run.ctx.signal, interrupt.signal]);

  run.runtime.active.set(threadID, interrupt);

  try {
    const ended = await readStream(run, { turnID, purpose, request, signal });

    if (run.ctx.signal.aborted) {
      return { kind: 'stopped' };
    }

    if (interrupt.signal.aborted) {
      writeRequestEnd(run, {
        ...key,
        outcome: 'interrupted',
        error: null,
        detail: 'interrupted',
        usage: ended.usage,
      });

      return { kind: 'ended', isRetry: false };
    }

    if (ended.event.kind === 'answer') {
      return { kind: 'answer', requestID, event: ended.event };
    }

    writeRequestEnd(run, {
      ...key,
      outcome: 'failed',
      error: ended.event.error,
      detail: ended.event.detail,
      usage: ended.usage,
    });

    return { kind: 'ended', isRetry: RETRY_FAILURES.has(ended.event.error) };
  } finally {
    run.runtime.active.delete(threadID);
  }
}

interface StreamPlan {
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
    for await (const event of run.runtime.provider.stream(plan.request, plan.signal)) {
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

interface RequestEnd {
  readonly turnID: string;
  readonly requestID: string;
  readonly purpose: RequestPurpose;
  readonly outcome: 'failed' | 'interrupted';
  readonly error: FailureKind | null;
  readonly detail: string;
  readonly usage: ModelUsage | null;
}

function writeRequestEnd(run: StepRun, end: RequestEnd): void {
  writeLoopEvent(run, LOOP_KINDS.requestEnded, {
    open: {
      turnID: end.turnID,
      requestID: end.requestID,
      purpose: end.purpose,
      outcome: end.outcome,
      ...(end.error === null ? {} : { error: end.error }),
      ...(end.usage === null ? {} : { usage: { ...end.usage } }),
    },
    payload: { detail: end.detail },
  });
}
