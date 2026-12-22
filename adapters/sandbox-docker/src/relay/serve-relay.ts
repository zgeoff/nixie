import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import type { ExecStream } from '@heynixie/sandbox';
import { parseRelayFrame } from './parse-relay-frame.ts';
import type { HostFrame, RelayFrame, RelayTarget } from './types.ts';

export interface RelayServer {
  // resolves once the relay listens, and rejects when it ends before that
  readonly ready: Promise<void>;

  // closes every connection
  readonly stop: () => void;
}

// The host half of a Docker sandbox's answer port: each connection the relay opens reaches the
// sandbox's own target. A frame in any other shape stops the relay.
export function serveRelay(stream: ExecStream, target: RelayTarget): RelayServer {
  const ready = Promise.withResolvers<void>();

  const sockets = new Map<number, Socket>();

  void settleQuietly(ready.promise);
  void readRelayFrames(stream, { target, sockets, ready });

  return {
    ready: ready.promise,
    stop: () => {
      closeSockets(sockets);
    },
  };
}

// A relay that went away fails its writes and readiness, which the reads already report.
async function settleQuietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch {}
}

interface RelayState {
  readonly target: RelayTarget;
  readonly sockets: Map<number, Socket>;
  readonly ready: PromiseWithResolvers<void>;
}

const decoder = new TextDecoder();

async function readRelayFrames(stream: ExecStream, state: RelayState): Promise<void> {
  try {
    for await (const message of stream.messages) {
      const frame = parseRelayFrame(parseJSON(decoder.decode(message)));

      if (frame === null) {
        state.ready.reject(new Error('the relay sent a frame the host refused'));

        await stream.stop();

        return;
      }

      applyRelayFrame(stream, state, frame);
    }

    state.ready.reject(new Error('the relay ended before it listened'));
  } catch (error) {
    state.ready.reject(error);
  } finally {
    closeSockets(state.sockets);
  }
}

function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

function applyRelayFrame(stream: ExecStream, state: RelayState, frame: RelayFrame): void {
  if (frame.type === 'ready') {
    state.ready.resolve();
  } else if (frame.type === 'open') {
    state.sockets.set(frame.id, openTargetSocket(stream, state, frame.id));
  } else if (frame.type === 'data') {
    state.sockets.get(frame.id)?.write(Buffer.from(frame.data, 'base64'));
  } else if (frame.type === 'end') {
    state.sockets.get(frame.id)?.end();
  } else {
    state.sockets.get(frame.id)?.destroy();
    state.sockets.delete(frame.id);
  }
}

const encoder = new TextEncoder();

function openTargetSocket(stream: ExecStream, state: RelayState, id: number): Socket {
  const socket = createConnection(state.target);

  const send = (frame: HostFrame): void => {
    const message = encoder.encode(JSON.stringify(frame));

    void settleQuietly(stream.send(message));
  };

  socket.on('data', (chunk: Buffer) => {
    send({ type: 'data', id, data: chunk.toString('base64') });
  });

  socket.on('end', () => {
    send({ type: 'end', id });
  });

  socket.on('close', () => {
    if (state.sockets.delete(id)) {
      send({ type: 'close', id });
    }
  });

  socket.on('error', () => {
    socket.destroy();
  });

  return socket;
}

// A sandbox that dies takes its connections with it, as an imp's do.
function closeSockets(sockets: Map<number, Socket>): void {
  for (const socket of sockets.values()) {
    socket.destroy();
  }

  sockets.clear();
}
