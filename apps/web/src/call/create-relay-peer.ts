import { ignoreRejection } from '@zgeoff/std';
import type { CallPeer } from './call-environment';

// Only the authenticated call API can issue the ticket. Never take the socket origin from it.
export function createRelayPeer(
  onRetry: (retry: boolean) => void,
  record: (event: string, measurement?: unknown) => void = () => {},
): CallPeer {
  const context = new AudioContext({ sampleRate: 24_000, latencyHint: 'interactive' });

  let source: MediaStream | null = null;
  const calibrated = Promise.withResolvers<void>();
  let node: AudioWorkletNode | null = null;
  let socket: WebSocket | null = null;
  let state: RTCPeerConnectionState = 'new';
  let notify: ((state: RTCPeerConnectionState) => void) | undefined;
  let cancelled: (() => void) | undefined;

  const change = (next: RTCPeerConnectionState) => {
    if (state === 'closed') {
      return;
    }

    state = next;
    notify?.(state);
  };

  const disconnect = () => {
    socket?.close();
    node?.disconnect();
    ignoreRejection(context.close(), 'it rejects only when the audio is closed already');
  };

  return {
    readConnectionState: () => state,
    addTrack: (_track, stream) => {
      if (stream instanceof MediaStream) {
        source = stream;
      }
    },
    onConnectionState: (listener) => {
      notify = listener;
    },
    prepare: async () => {
      if (!source || context.sampleRate !== 24_000) {
        throw new Error('Microphone unavailable');
      }

      await context.resume();
      await context.audioWorklet.addModule('/voice/audio.js');

      const processor = new AudioWorkletNode(context, 'call-audio', { outputChannelCount: [1] });

      node = processor;

      processor.port.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (event.data === 'calibrated') {
          calibrated.resolve();
        }
      });

      processor.port.start();

      const filter = context.createBiquadFilter();

      filter.type = 'highpass';
      filter.frequency.value = 130;
      filter.Q.value = -3;

      context
        .createMediaStreamSource(source)
        .connect(filter)
        .connect(processor)
        .connect(context.destination);
    },
    connect: async (ticket) => {
      if (!ticket || !node || state === 'closed') {
        throw new Error('Missing relay connection');
      }

      const url = new URL('/rpc/calls/audio', location.href);

      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';

      url.searchParams.set('ticket', ticket);

      const channel = new WebSocket(url);

      socket = channel;
      channel.binaryType = 'arraybuffer';

      const opened = Promise.withResolvers<void>();

      const fail = () => {
        if (state === 'closed') {
          return;
        }

        calibrated.resolve();
        opened.reject(new Error('Audio disconnected'));
        channel.close();

        change('failed');
      };

      cancelled = () => {
        opened.reject(new Error('Call ended'));
      };

      const timer = setTimeout(fail, 12_000);

      channel.addEventListener('close', fail);
      channel.addEventListener('error', fail);

      const processor = node;

      processor.addEventListener('processorerror', fail);

      processor.port.addEventListener('message', (event: MessageEvent<unknown>) => {
        const data = event.data;

        if (!(data instanceof ArrayBuffer)) {
          if (typeof data === 'string') {
            record(data);
          } else {
            record('levels', data);
          }
        }

        if (channel.readyState !== WebSocket.OPEN) {
          return;
        }

        if (channel.bufferedAmount > 48_000) {
          fail();

          return;
        }

        if (data instanceof ArrayBuffer) {
          const frame = source?.getAudioTracks()[0]?.enabled === true ? data : new ArrayBuffer(960);

          channel.send(frame);
        } else if (
          typeof data === 'object' &&
          data !== null &&
          'kind' in data &&
          data.kind === 'drained' &&
          'reply' in data &&
          typeof data.reply === 'number'
        ) {
          channel.send(`drained:${String(data.reply)}`);
        } else if (data === 'overlap' || data === 'quiet') {
          channel.send(data);
        }
      });

      processor.port.start();

      channel.addEventListener('message', (event: MessageEvent<unknown>) => {
        const data = event.data;

        if (state === 'closed') {
          return;
        }

        if (data instanceof ArrayBuffer) {
          processor.port.postMessage(data, [data]);

          return;
        }

        if (data === 'retry' || data === 'retry:commit' || data === 'retry:cancel') {
          record(data);
          onRetry(true);

          return;
        }

        if (typeof data === 'string' && /^(?:response|finished):[0-9]+$/u.test(data)) {
          const [kind, reply] = data.split(':');

          record(kind ?? 'response');

          if (kind === 'response') {
            onRetry(false);
          }

          processor.port.postMessage({ kind, reply: Number(reply) }, []);

          return;
        }

        if (data === 'ready') {
          record('ready');

          opened.resolve();

          return;
        }

        if (data === 'heard') {
          record('heard');

          processor.port.postMessage(data, []);
        }
      });

      try {
        await opened.promise;
        await calibrated.promise;

        if (state === 'failed') {
          throw new Error('Relay disconnected');
        }

        processor.port.postMessage('ready', []);

        change('connected');
      } finally {
        clearTimeout(timer);
      }
    },
    setMuted: (muted) => {
      const mode = muted ? 'mute' : 'unmute';

      node?.port.postMessage(mode, []);
    },
    close: () => {
      state = 'closed';

      calibrated.resolve();
      cancelled?.();
      disconnect();
    },
  };
}
