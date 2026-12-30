import { ignoreRejection } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import type { MicrophoneStream } from '../../../system/microphone/types.ts';
import type { CallAudio, CallAudioHandlers } from '../types.ts';
import { toMixerOrder } from './to-mixer-order.ts';
import type { MixerNews, MixerOrder } from './worklet/create-sound-mixer.ts';

const SAMPLE_RATE = 24_000;

// Plays the call and listens to the microphone, in an audio worklet. It resolves once the worklet has
// heard the room, and rejects when the signal aborts before that.
export async function openCallAudio(
  stream: MicrophoneStream,
  handlers: CallAudioHandlers,
  signal: AbortSignal,
): Promise<CallAudio> {
  if (!(stream instanceof MediaStream)) {
    throw new TypeError('the microphone gave no media stream');
  }

  const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });

  // A browser may leave a resume pending for good, so nothing here waits on one alone.
  let stopWatching: (() => void) | undefined;

  const aborted = new Promise<never>((_resolve, reject) => {
    const giveUp = (): void => {
      reject(new Error('the sound did not open in time', { cause: signal.reason }));
    };

    signal.addEventListener('abort', giveUp, { once: true });

    stopWatching = () => {
      signal.removeEventListener('abort', giveUp);
    };
  });

  try {
    return await Promise.race([openWorklet(context, stream, handlers), aborted]);
  } catch (error) {
    closeContext(context);
    throw error;
  } finally {
    stopWatching?.();
  }
}

async function openWorklet(
  context: AudioContext,
  stream: MediaStream,
  handlers: CallAudioHandlers,
): Promise<CallAudio> {
  if (context.sampleRate !== SAMPLE_RATE) {
    throw new Error('this browser plays no 24 kHz sound');
  }

  await context.resume();

  // Only the build turns this into an address, so nothing but a call asks for it.
  const worklet = await import('./worklet/call-audio.ts?worker&url');

  await context.audioWorklet.addModule(worklet.default);

  const node = new AudioWorkletNode(context, 'call-audio', { outputChannelCount: [1] });

  const calibrated = new Promise<void>((resolve, reject) => {
    node.addEventListener('processorerror', () => {
      reject(new Error('the audio worklet failed'));

      handlers.onFailed();
    });

    node.port.addEventListener('message', (event: MessageEvent<MixerNews>) => {
      const news = event.data;

      if (news === 'calibrated') {
        resolve();
      }

      noteNews(news, handlers);
    });
  });

  node.port.start();

  // Takes the rumble of a desk or a street off what the microphone hears.
  const filter = context.createBiquadFilter();

  filter.type = 'highpass';
  filter.frequency.value = 130;
  filter.Q.value = -3;

  context
    .createMediaStreamSource(stream)
    .connect(filter)
    .connect(node)
    .connect(context.destination);

  await calibrated;

  const send = (order: MixerOrder): void => {
    const moved = order instanceof ArrayBuffer ? [order] : [];

    node.port.postMessage(order, moved);
  };

  return {
    play: send,
    signal: (signal) => {
      const order = toMixerOrder(signal);

      if (order !== null) {
        send(order);
      }
    },
    reset: () => {
      send('reset');
    },
    setMuted: (isMuted) => {
      const order = isMuted ? 'mute' : 'unmute';

      // The browser then shows the microphone as muted too.
      for (const track of stream.getAudioTracks()) {
        track.enabled = !isMuted;
      }

      send(order);
    },
    close: () => {
      node.disconnect();

      closeContext(context);
    },
  };
}

function noteNews(news: MixerNews, handlers: CallAudioHandlers): void {
  match(news)
    .with(P.instanceOf(Int16Array<ArrayBuffer>), (frame) => {
      handlers.onFrame(frame.buffer);
    })
    .with('overlap', 'quiet', (event) => {
      handlers.onEvent(event);
      handlers.onSignal(event);
    })
    .with('calibrated', 'paused', 'playing', 'listening', (event) => {
      handlers.onEvent(event);
    })
    .with({ kind: 'drained' }, (drained) => {
      handlers.onEvent(drained.kind);
      handlers.onSignal(`drained:${String(drained.reply)}`);
    })
    .with({ kind: 'levels' }, (levels) => {
      handlers.onEvent(levels.kind, levels);
    })
    .exhaustive();
}

function closeContext(context: AudioContext): void {
  ignoreRejection(context.close(), 'it rejects only when the audio is closed already');
}
