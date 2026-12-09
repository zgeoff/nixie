import type { LoopGuestFrame, LoopHostFrame, ModelAnswer } from '@heynixie/wire/loop';
import type { LoopGuest, StartLoopGuest } from '../loop/types';

// One reply for each request frame, in order. An answer goes out at once, on a release or on an
// abort of its request. A stale request number sends one frame under that number first. A close
// ends the channel with no answer, as a guest that died does.
export type ScriptedReply =
  | {
      readonly kind: 'answer';
      readonly answer: ModelAnswer;
      readonly when?: 'at_once' | 'on_release' | 'on_abort';
      readonly staleRequest?: number;
    }
  | { readonly kind: 'close' };

export interface ScriptedLoopGuest {
  readonly guest: LoopGuest;

  // starts the same guest, for a step that takes a start function
  readonly startGuest: StartLoopGuest;

  // every frame the host sent, in order
  readonly sent: readonly LoopHostFrame[];

  // sends the oldest answer held for a release
  readonly releaseAnswer: () => void;
}

interface HeldAnswer {
  readonly request: number;
  readonly answer: ModelAnswer;
  readonly when: 'on_release' | 'on_abort';
}

export function buildScriptedLoopGuest(replies: readonly ScriptedReply[]): ScriptedLoopGuest {
  const sent: LoopHostFrame[] = [];
  const pending = [...replies];
  const held: HeldAnswer[] = [];
  const channel = buildChannel();

  const sendAnswer = (request: number, answer: ModelAnswer) => {
    channel.push({ request, ...answer });
  };

  const guest: LoopGuest = {
    send: (frame) => {
      if (channel.isClosed()) {
        return Promise.reject(new Error('the guest channel is closed'));
      }

      sent.push(frame);

      if (frame.type === 'abort') {
        const entry = held.find(
          (candidate) => candidate.request === frame.request && candidate.when === 'on_abort',
        );

        if (entry !== undefined) {
          held.splice(held.indexOf(entry), 1);

          sendAnswer(entry.request, entry.answer);
        }

        return Promise.resolve();
      }

      const reply = pending.shift();

      if (reply === undefined) {
        return Promise.reject(new Error(`no scripted reply for request ${frame.request}`));
      }

      if (reply.kind === 'close') {
        channel.close();

        return Promise.resolve();
      }

      if (reply.staleRequest !== undefined) {
        sendAnswer(reply.staleRequest, reply.answer);
      }

      const when = reply.when ?? 'at_once';

      if (when === 'at_once') {
        sendAnswer(frame.request, reply.answer);
      } else {
        held.push({ request: frame.request, answer: reply.answer, when });
      }

      return Promise.resolve();
    },
    frames: channel.frames,
    stop: () => {
      channel.close();

      return Promise.resolve();
    },
  };

  return {
    sent,
    guest,
    startGuest: () => Promise.resolve(guest),
    releaseAnswer: () => {
      const entry = held.find((candidate) => candidate.when === 'on_release');

      if (entry === undefined) {
        throw new Error('no answer waits for a release');
      }

      held.splice(held.indexOf(entry), 1);

      sendAnswer(entry.request, entry.answer);
    },
  };
}

interface Channel {
  readonly frames: AsyncIterable<LoopGuestFrame>;
  readonly push: (frame: LoopGuestFrame) => void;
  readonly close: () => void;
  readonly isClosed: () => boolean;
}

interface ChannelState {
  readonly queued: LoopGuestFrame[];
  isClosed: boolean;
  wake: (() => void) | null;
}

// The frames sent before a close still reach the reader, and the iteration then ends.
function buildChannel(): Channel {
  const state: ChannelState = { queued: [], isClosed: false, wake: null };

  const notify = () => {
    state.wake?.();
    state.wake = null;
  };

  return {
    frames: { [Symbol.asyncIterator]: () => streamChannelFrames(state) },
    push: (frame) => {
      if (!state.isClosed) {
        state.queued.push(frame);

        notify();
      }
    },
    close: () => {
      state.isClosed = true;

      notify();
    },
    isClosed: () => state.isClosed,
  };
}

async function* streamChannelFrames(state: ChannelState): AsyncGenerator<LoopGuestFrame> {
  while (true) {
    const next = state.queued.shift();

    if (next !== undefined) {
      yield next;
    } else if (state.isClosed) {
      return;
    } else {
      await waitForChannelChange(state);
    }
  }
}

function waitForChannelChange(state: ChannelState): Promise<void> {
  return new Promise((resolve) => {
    state.wake = resolve;
  });
}
