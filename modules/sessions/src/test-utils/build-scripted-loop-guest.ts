import type { LoopGuestFrame, LoopHostFrame, ModelAnswer } from '@heynixie/wire/loop';
import type { LoopGuest, StartLoopGuest } from '../loop/types';

// One reply for each request frame, in order, whichever guest gets the request. An answer goes out
// at once, on a release or on an abort of its request; a stale request number sends a frame first.
// A close ends the channel with no answer, as a guest that died does, at its request or its start.
export type ScriptedReply =
  | {
      readonly kind: 'answer';
      readonly answer: ModelAnswer;
      readonly when?: 'at_once' | 'on_release' | 'on_abort';
      readonly staleRequest?: number;
    }
  | { readonly kind: 'close'; readonly at?: 'request' | 'start' };

export interface ScriptedLoopGuest {
  // the guest that the first start gives
  readonly guest: LoopGuest;

  // gives the first guest, then a fresh guest on each later start, as a step replaces a guest; it
  // reads neither the sandbox nor the command
  readonly startGuest: () => ReturnType<StartLoopGuest>;

  // every frame the host sent to any of the guests, in order
  readonly sent: readonly LoopHostFrame[];

  // sends the oldest answer held for a release by a guest that has not stopped
  readonly releaseAnswer: () => void;

  // queues replies after the ones the guest started with
  readonly addReplies: (replies: readonly ScriptedReply[]) => void;

  // closes the channel of every guest that has not stopped, as a kill of the guest does, and gives
  // how many it closed
  readonly killGuests: () => number;

  // how many guests have not stopped, with no change to any of them
  readonly countGuests: () => number;
}

interface Channel {
  readonly frames: AsyncIterable<LoopGuestFrame>;
  readonly push: (frame: LoopGuestFrame) => void;
  readonly close: () => void;
  readonly isClosed: () => boolean;
}

interface HeldAnswer {
  readonly request: number;
  readonly answer: ModelAnswer;
  readonly when: 'on_release' | 'on_abort';
  readonly channel: Channel;
}

interface Script {
  readonly sent: LoopHostFrame[];
  readonly pending: ScriptedReply[];
  readonly held: HeldAnswer[];
  readonly channels: Channel[];
}

export function buildScriptedLoopGuest(replies: readonly ScriptedReply[]): ScriptedLoopGuest {
  const script: Script = { sent: [], pending: [...replies], held: [], channels: [] };
  const guest = buildGuest(script);
  const starts = { count: 0 };

  return {
    sent: script.sent,
    guest,
    startGuest: () => {
      starts.count += 1;

      const started = starts.count === 1 ? guest : buildGuest(script);
      const [next] = script.pending;

      if (next?.kind === 'close' && next.at === 'start') {
        script.pending.shift();
        script.channels.at(-1)?.close();
      }

      return Promise.resolve(started);
    },
    releaseAnswer: () => {
      const entry = script.held.find(
        (candidate) => candidate.when === 'on_release' && !candidate.channel.isClosed(),
      );

      if (entry === undefined) {
        throw new Error('no answer waits for a release');
      }

      script.held.splice(script.held.indexOf(entry), 1);
      entry.channel.push({ request: entry.request, ...entry.answer });
    },
    addReplies: (added) => {
      script.pending.push(...added);
    },
    killGuests: () => {
      const live = script.channels.filter((channel) => !channel.isClosed());

      for (const channel of live) {
        channel.close();
      }

      return live.length;
    },
    countGuests: () => script.channels.filter((channel) => !channel.isClosed()).length,
  };
}

function buildGuest(script: Script): LoopGuest {
  const channel = buildChannel();

  script.channels.push(channel);

  const sendAnswer = (request: number, answer: ModelAnswer) => {
    channel.push({ request, ...answer });
  };

  return {
    send: (frame) => {
      if (channel.isClosed()) {
        return Promise.reject(new Error('the guest channel is closed'));
      }

      script.sent.push(frame);

      if (frame.type === 'abort') {
        const entry = script.held.find(
          (candidate) =>
            candidate.channel === channel &&
            candidate.request === frame.request &&
            candidate.when === 'on_abort',
        );

        if (entry !== undefined) {
          script.held.splice(script.held.indexOf(entry), 1);

          sendAnswer(entry.request, entry.answer);
        }

        return Promise.resolve();
      }

      const reply = script.pending.shift();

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
        script.held.push({ request: frame.request, answer: reply.answer, when, channel });
      }

      return Promise.resolve();
    },
    frames: channel.frames,
    stop: () => {
      channel.close();

      return Promise.resolve();
    },
  };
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
