import type { ReservedReply } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type {
  FailureKind,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ModelUsage,
  RequestEnded,
  SentTo,
} from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { toRequestAccount } from '../state/to-request-account.ts';
import type { RequestPurpose } from '../state/types.ts';
import type { LoopModel, LoopRequest, ModelWait } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './collect-answer-text.ts';
import { endWhenSilent } from './end-when-silent.ts';
import { findOversize } from './find-oversize.ts';
import type { Oversize } from './find-oversize.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { logSummaryFailure } from './log-summary-failure.ts';
import type { BuiltRequest } from './read-model-request.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import { sendTurnRestarted } from './send-turn-restarted.ts';
import { sendUpdate } from './send-update.ts';
import { sendWaitEnded } from './send-wait-ended.ts';
import { toJsonObject } from './to-json-object.ts';
import type { StepRun } from './types.ts';

export type AnswerEvent = Extract<ModelEvent, { kind: 'answer' }>;

// What the record of a request's start says, for whoever hears of its end.
type StartedRequest = Pick<RequestEnded, 'requestID' | 'startedAtMs' | 'startedSeq'> & {
  readonly sentTo: SentTo;
};

export type SentRequest =
  | ({
      readonly kind: 'answer';
      readonly reservation: ReservedReply | null;
      readonly event: AnswerEvent;
    } & StartedRequest)
  | { readonly kind: 'ended' }
  | { readonly kind: 'stopped' }

  // The rules refuse the place the model is at, so nothing was sent and no request began.
  | { readonly kind: 'refused'; readonly wait: ModelWait }

  // It takes more bytes than the provider carries, so nothing was sent and no request began.
  | ({ readonly kind: 'too-large' } & Oversize);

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
  built: BuiltRequest,
  start: RequestStart,
): Promise<SentRequest> {
  const sent = await runUntilInterrupted(run, turnID, (interrupted) =>
    runUncutRequest(run, { turnID, built, start, interrupted }),
  );

  return sent ?? { kind: 'ended' };
}

interface UncutRequest {
  readonly turnID: string;
  readonly built: BuiltRequest;
  readonly start: RequestStart;
  readonly interrupted: AbortSignal;
}

async function runUncutRequest(run: StepRun, sending: UncutRequest): Promise<SentRequest> {
  const model = run.runtime.model;

  invariant(model !== null, 'a request step runs only once the thread has a model');

  const signal = AbortSignal.any([run.ctx.signal, sending.interrupted]);
  const leaving: { request: LoopRequest | null } = { request: null };

  const opened = await model.openProvider(signal, () => {
    invariant(leaving.request !== null, 'a request leaves only once its start is recorded');

    return leaving.request;
  });

  if (opened.kind === 'refused') {
    return opened;
  }

  sendWaitEnded(run);

  try {
    return await runOpenedRequest(run, sending, {
      model,
      provider: opened.provider,
      signal,
      noteRequest: (request) => {
        leaving.request = request;
      },
    });
  } finally {
    opened.close();
  }
}

interface RequestRoute {
  readonly model: LoopModel;
  readonly provider: ModelProvider;

  // Names the request for whoever hears of it as it leaves.
  readonly noteRequest: (request: LoopRequest) => void;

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

  const live = await sending.built.readLive?.();

  const built = live ?? sending.built;
  const oversize = findOversize(built.request, route.provider.maxRequestBytes);

  if (oversize !== null) {
    return { kind: 'too-large', ...oversize };
  }

  const recorded = await run.ctx.write(async (tx) => {
    const id = tx.newID();
    const choice = model.choice;
    const account = toRequestAccount(model.choice);

    const event = await appendLoopEvent(tx, threadID, LOOP_KINDS.requestStarted, {
      clear: {
        turnID,
        requestID: id,
        purpose: start.purpose,
        contextWindow: model.contextWindow,
        choice: {
          provider: choice.provider,
          model: choice.model,
          effort: choice.effort,
          ...(choice.cacheFor === undefined ? {} : { cacheFor: choice.cacheFor }),
          ...(choice.upstream === undefined ? {} : { upstream: choice.upstream }),
        },
        account,
        ...(start.cutBy === null ? {} : { cutBy: start.cutBy }),
        ...(run.isTurnFull ? { isFull: true } : {}),
        selection: toJsonObject({
          ...built.selection,
          version: run.thread.step.start.version,
        }),
      },
      payload: {
        ownerName: run.runtime.ownerName,
        ...(run.runtime.agentName === undefined ? {} : { agentName: run.runtime.agentName }),
      },
    });

    return {
      reservation: start.purpose === 'turn' ? await run.thread.reserveReply(tx.wired) : null,
      requestID: id,
      startedAtMs: tx.nowMs,
      startedSeq: event.seq,
      sentTo: { provider: model.provider, model: model.model, ...account },
    };
  });

  const { reservation, ...started } = recorded;

  route.noteRequest({
    requestID: started.requestID,
    ...(built.skipCopy === true ? { skipCopy: true } : {}),
  });

  const key = {
    ...started,
    turnID,
    purpose: start.purpose,
    cacheKey: built.request.cacheKey,
  };

  const ended = await readStream(run, {
    provider: route.provider,
    turnID,
    messageID: reservation?.messageID,
    request: built.request,
    signal: route.signal,
  });

  if (run.ctx.signal.aborted) {
    return { kind: 'stopped' };
  }

  if (interrupted.aborted) {
    await writeRequestEnd(run, {
      ...key,
      error: null,
      cutBy: 'user',
      detail: 'interrupted',
      usage: ended.usage,
      isFree: ended.isFree,
    });

    return { kind: 'ended' };
  }

  // A request can stream words that the provider then discards, even on a successful tool call.
  if (
    ended.hasText &&
    (ended.event.kind === 'failed' || collectAnswerText(ended.event.message) === '')
  ) {
    sendTurnRestarted(run, turnID);
  }

  if (ended.event.kind === 'answer') {
    if (
      start.purpose === 'turn' &&
      ended.event.stop === 'output_cap' &&
      collectAnswerText(ended.event.message) === ''
    ) {
      await writeRequestEnd(run, {
        ...key,
        error: 'unknown',
        stop: 'output_cap',
        ...(ended.event.maxTokens === undefined ? {} : { maxTokens: ended.event.maxTokens }),
        detail: 'The model reached its output limit before replying.',
        usage: ended.usage,
        isFree: false,
      });

      return { kind: 'ended' };
    }

    return {
      kind: 'answer',
      ...started,
      reservation,
      event: ended.event,
    };
  }

  await writeRequestEnd(run, {
    ...key,
    error: ended.event.error,
    ...(ended.event.retryAtMs === undefined ? {} : { retryAtMs: ended.event.retryAtMs }),
    detail: built.skipCopy === true ? 'The model request failed.' : ended.event.detail,
    usage: ended.usage,
    isFree: ended.isFree,
  });

  return { kind: 'ended' };
}

interface StreamPlan {
  readonly provider: ModelProvider;
  readonly turnID: string;
  readonly messageID: string | undefined;
  readonly request: ModelRequest;
  readonly signal: AbortSignal;
}

interface StreamEnd {
  readonly hasText: boolean;
  readonly event: Extract<ModelEvent, { kind: 'answer' | 'failed' }>;
  readonly usage: ModelUsage | null;
  readonly isFree: boolean;
}

async function readStream(run: StepRun, plan: StreamPlan): Promise<StreamEnd> {
  const threadID = run.thread.threadID;

  const silent = new AbortController();

  let hasText = false;

  const events = endWhenSilent(
    plan.provider.stream(plan.request, AbortSignal.any([plan.signal, silent.signal])),
    {
      sleep: run.runtime.sleep,
      silentAfterMs: run.runtime.settings.silentAfterMs,
      cut: () => {
        silent.abort();
      },
    },
  );

  try {
    for await (const event of events) {
      if (event.kind === 'text-delta' && plan.messageID !== undefined) {
        hasText ||= event.text.trim() !== '';

        sendUpdate(run.runtime, {
          kind: 'text-delta',
          threadID,
          turnID: plan.turnID,
          messageID: plan.messageID,
          text: event.text,
        });
      }

      if (event.kind === 'answer') {
        return { hasText, event, usage: event.usage ?? null, isFree: false };
      }

      if (event.kind === 'failed') {
        return { hasText, event, usage: event.usage ?? null, isFree: event.isFree === true };
      }
    }

    return {
      hasText,
      event: { kind: 'failed', error: 'unknown', detail: 'the model stream ended with no answer' },
      usage: null,
      isFree: false,
    };
  } catch (error) {
    return {
      hasText,
      event: {
        kind: 'failed',
        error: 'unknown',
        detail: `the model stream failed: ${error instanceof Error ? error.message : String(error)}`,
      },
      usage: null,
      isFree: false,
    };
  }
}

interface RequestEnd extends StartedRequest {
  readonly stop?: 'output_cap';
  readonly maxTokens?: number;
  readonly turnID: string;
  readonly purpose: RequestPurpose;
  readonly cacheKey: string;

  // Why it failed, or null for one that was cut, which says by what.
  readonly error: FailureKind | null;
  readonly cutBy?: NonNullable<RequestEnded['cutBy']>;
  readonly retryAtMs?: number;
  readonly detail: string;
  readonly usage: ModelUsage | null;
  readonly isFree: boolean;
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
        outcome: end.error === null ? 'interrupted' : 'failed',
        ...(end.error === null ? {} : { error: end.error }),
        ...(end.stop === undefined ? {} : { stop: end.stop }),
        ...(end.maxTokens === undefined ? {} : { maxTokens: end.maxTokens }),
        ...(end.cutBy === undefined ? {} : { cutBy: end.cutBy }),
        ...(end.retryAtMs === undefined ? {} : { retryAtMs: end.retryAtMs }),
        ...(end.usage === null ? {} : { usage: { ...end.usage } }),
      },
      payload: { detail: end.detail },
    });

    await run.runtime.hearPriced(tx.wired, {
      turnID: end.turnID,
      requestID: end.requestID,
      startedAtMs: end.startedAtMs,
      startedSeq: end.startedSeq,
      sentTo: end.sentTo,
      purpose: end.purpose,
      error: end.error,
      ...(end.cutBy === undefined ? {} : { cutBy: end.cutBy }),
      usage: end.usage,
      isFree: end.isFree,
    });
  });

  if (end.purpose === 'compaction' && end.error !== null) {
    logSummaryFailure(run, end);
  }

  if (isGivenUp) {
    await run.runtime.guests.close();
  }
}
