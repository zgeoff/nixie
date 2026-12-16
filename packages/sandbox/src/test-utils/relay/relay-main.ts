import type { Socket } from 'node:net';
import { createServer } from 'node:net';
import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { isRecord } from '@zgeoff/std';
import { GUEST_TOOL_PORT } from '../../constants.ts';
import type { RelayFrame } from './types.ts';

// Runs inside a Docker test sandbox: each connection to the tool port on the guest's loopback goes
// to the host as frames on stdout, and the host's bytes come back as frames on stdin.

const sockets = new Map<number, Socket>();

const writer = Bun.stdout.writer();

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const counter = { next: 0 };

function writeFrame(frame: RelayFrame): void {
  const message = encoder.encode(JSON.stringify(frame));

  void writer.write(encodeFrame(message));
  void writer.flush();
}

const server = createServer((socket) => {
  const id = counter.next;

  counter.next += 1;

  sockets.set(id, socket);

  writeFrame({ type: 'open', id });

  socket.on('data', (chunk: Buffer) => {
    writeFrame({ type: 'data', id, data: chunk.toString('base64') });
  });

  socket.on('end', () => {
    writeFrame({ type: 'end', id });
  });

  socket.on('close', () => {
    if (sockets.delete(id)) {
      writeFrame({ type: 'close', id });
    }
  });

  socket.on('error', () => {
    socket.destroy();
  });
});

server.listen(GUEST_TOOL_PORT, '127.0.0.1', () => {
  writeFrame({ type: 'ready' });
});

const decode = makeFrameDecoder(16 * 1024 * 1024);

for await (const chunk of Bun.stdin.stream()) {
  for (const message of decode(chunk)) {
    const frame: unknown = JSON.parse(decoder.decode(message));

    applyHostFrame(frame);
  }
}

process.exit(0);

// The host is trusted here, so a frame in another shape only closes its connection.
function applyHostFrame(frame: unknown): void {
  const id = isRecord(frame) ? frame['id'] : null;
  const socket = typeof id === 'number' ? sockets.get(id) : undefined;

  if (!isRecord(frame) || typeof id !== 'number' || socket === undefined) {
    return;
  }

  const data = frame['data'];

  if (frame['type'] === 'data' && typeof data === 'string') {
    socket.write(Buffer.from(data, 'base64'));
  } else if (frame['type'] === 'end') {
    socket.end();
  } else {
    sockets.delete(id);
    socket.destroy();
  }
}
