import { ignoreRejection } from '@zgeoff/std';
import type { MicrophoneStream } from '../../../system/microphone/types.ts';
import type { CallAudio, CallAudioHandlers } from '../types.ts';
import { toMixerOrder } from './to-mixer-order.ts';
import type { MixerNews, MixerOrder } from './worklet/create-sound-mixer.ts';

const SAMPLE_RATE = 24_000;

// Plays the call and listens to the microphone, in an audio worklet. It resolves once the worklet has
// heard the room.
export async function openCallAudio(
  stream: MicrophoneStream,
  handlers: CallAudioHandlers,
): Promise<CallAudio> {
  if (!(stream instanceof MediaStream)) {
    throw new TypeError('the microphone gave no media stream');
  }

  const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });

  const close = (): void => {
    ignoreRejection(context.close(), 'it rejects only when the audio is closed already');
  };

  try {
    if (context.sampleRate !== SAMPLE_RATE) {
      throw new Error('this browser plays no 24 kHz sound');
    }

    await context.resume();

    // Only the build turns this into an address, so nothing but a call asks for it.
    const worklet = await import('./worklet/call-audio.ts?worker&url');

    await context.audioWorklet.addModule(worklet.default);

    const node = new AudioWorkletNode(context, 'call-audio', { outputChannelCount: [1] });

    const calibrated = Promise.withResolvers<void>();

    node.addEventListener('processorerror', () => {
      calibrated.reject(new Error('the audio worklet failed'));
      handlers.onFailed();
    });

    node.port.addEventListener('message', (event: MessageEvent<MixerNews>) => {
      const news = event.data;

      if (news === 'calibrated') {
        calibrated.resolve();
      }

      noteNews(news, handlers);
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

    await calibrated.promise;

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

        send(order);
      },
      close: () => {
        node.disconnect();

        close();
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

function noteNews(news: MixerNews, handlers: CallAudioHandlers): void {
  if (news instanceof Int16Array) {
    handlers.onFrame(news.buffer);
  } else if (typeof news === 'string') {
    handlers.onEvent(news);

    if (news === 'overlap' || news === 'quiet') {
      handlers.onSignal(news);
    }
  } else if (news.kind === 'drained') {
    handlers.onEvent(news.kind);
    handlers.onSignal(`drained:${String(news.reply)}`);
  } else {
    handlers.onEvent(news.kind, news);
  }
}
