import type { LoopGuestFrame, LoopHostFrame, ModelCallUsage } from '@heynixie/wire/loop';
import { resolveBeforeAbort } from './resolve-before-abort';
import type { LoopGuest } from './types';

type AnswerFrame = Extract<LoopGuestFrame, { type: 'answer' }>;

type FailedFrame = Extract<LoopGuestFrame, { type: 'failed' }>;

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

// How a request ended: the guest's answer or failure, a channel that closed with no answer, or an
// interrupt, with the usage of the frame that ended the request when one came in time.
export type RequestEnd =
  | { readonly kind: 'answer'; readonly frame: AnswerFrame }
  | { readonly kind: 'failed'; readonly frame: FailedFrame }
  | { readonly kind: 'closed' }
  | { readonly kind: 'aborted'; readonly usage: ModelCallUsage | null };

export interface RequestWatch {
  // an interrupt of the step: the request ends as aborted, and the step keeps its lease
  readonly interrupt: AbortSignal;

  // a stop of the task: the step sends the abort, stops its guest and stores nothing more
  readonly stop: AbortSignal;

  // runs once the request frame has gone
  readonly afterSend: () => Promise<void>;

  readonly log: (event: string, fields: Readonly<Record<string, string | number>>) => void;
}

const abortWaitMs = 5000;

// A frame for another request is dropped with a log line. Every wait gives way to a stop, a stalled
// send included, and a stop throws once the guest has stopped. No abort frame is awaited, so a
// guest that takes none is still stopped.
export async function runLoopRequest(
  guest: LoopGuest,
  frame: RequestFrame,
  watch: RequestWatch,
): Promise<RequestEnd> {
  const cut = AbortSignal.any([watch.interrupt, watch.stop]);

  if (cut.aborted) {
    await stopOnStop(guest, watch.stop);

    return { kind: 'aborted', usage: null };
  }

  const reader = makeFrameReader(guest);

  const sent = await resolveBeforeAbort(sendRequest(guest, frame), cut);

  if (sent.kind === 'value' && !sent.value) {
    return { kind: 'closed' };
  }

  const ended =
    sent.kind === 'value' ? await readAfterSend(reader, frame.request, cut, watch) : null;

  if (ended !== null) {
    return ended;
  }

  const deadline = AbortSignal.any([AbortSignal.timeout(abortWaitMs), watch.stop]);

  void sendAbort(guest, frame.request);

  await stopOnStop(guest, watch.stop);

  const late = await readRequestEnd(reader, frame.request, deadline, watch);

  await stopOnStop(guest, watch.stop);

  if (late === null || late.kind === 'closed' || late.kind === 'aborted') {
    await guest.stop();

    return { kind: 'aborted', usage: null };
  }

  return { kind: 'aborted', usage: late.frame.usage ?? null };
}

async function stopOnStop(guest: LoopGuest, stop: AbortSignal): Promise<void> {
  if (stop.aborted) {
    await guest.stop();

    stop.throwIfAborted();
  }
}

type FrameResult = IteratorResult<LoopGuestFrame, undefined>;

interface FrameReader {
  readonly read: () => Promise<FrameResult>;
  readonly take: () => void;
}

// One read of the channel stays pending across a signal, so the frame it gets is never lost.
function makeFrameReader(guest: LoopGuest): FrameReader {
  const iterator = guest.frames[Symbol.asyncIterator]();
  const state: { pending: Promise<FrameResult> | null } = { pending: null };

  return {
    read: () => {
      state.pending ??= iterator.next();

      return state.pending;
    },
    take: () => {
      state.pending = null;
    },
  };
}

// A guest whose channel closed before it took the request answers nothing, as one that closes after.
async function sendRequest(guest: LoopGuest, frame: RequestFrame): Promise<boolean> {
  try {
    await guest.send(frame);

    return true;
  } catch {
    return false;
  }
}

// Gives null when the signal aborts first.
async function readAfterSend(
  reader: FrameReader,
  request: number,
  signal: AbortSignal,
  watch: RequestWatch,
): Promise<RequestEnd | null> {
  const after = await resolveBeforeAbort(watch.afterSend(), signal);

  return after.kind === 'value' ? readRequestEnd(reader, request, signal, watch) : null;
}

// Gives null when the signal aborts first.
async function readRequestEnd(
  reader: FrameReader,
  request: number,
  signal: AbortSignal,
  watch: RequestWatch,
): Promise<RequestEnd | null> {
  for (;;) {
    if (signal.aborted) {
      return null;
    }

    const read = await resolveBeforeAbort(reader.read(), signal);

    if (read.kind === 'aborted') {
      return null;
    }

    const next = read.value;

    reader.take();

    if (next.done === true) {
      return { kind: 'closed' };
    }

    if (next.value.request === request) {
      return next.value.type === 'answer'
        ? { kind: 'answer', frame: next.value }
        : { kind: 'failed', frame: next.value };
    }

    watch.log('loop_frame.dropped', { request: next.value.request, open: request });
  }
}

// A guest that cannot take the abort is stopped by its caller, so a failed send changes nothing.
async function sendAbort(guest: LoopGuest, request: number): Promise<void> {
  try {
    await guest.send({ type: 'abort', request });
  } catch {
    // the channel closed; the guest is stopped next
  }
}
