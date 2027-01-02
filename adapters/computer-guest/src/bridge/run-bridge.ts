import type { Socket } from 'node:net';
import { connect } from 'node:net';
import { FRAME_HEADER_BYTES } from '@heynixie/wire';
import type { Clock } from '@zgeoff/std';
import { withFileLock } from '@zgeoff/std/with-file-lock';

export interface BridgeOptions {
  readonly input: ReadableStream<Uint8Array>;
  readonly write: (bytes: Uint8Array) => Promise<void>;
  readonly socketPath: string;

  // held by the one bridge that looks for the guest or starts it, so that two never start two
  readonly lockPath: string;

  // starts the guest apart from this process, and returns at once
  readonly startGuest: (() => void) | null;

  // how long a guest gets to end and the next one to listen
  readonly startWaitMs: number;
  readonly clock: Clock;
}

// Carries bytes between nixie and the guest, until either side closes. It starts a guest when none
// answers, and another one when the guest ends at the hello, as one that worked for another nixie does.
export async function runBridge(options: BridgeOptions): Promise<void> {
  const reader = options.input.getReader();

  const opened = await readFirstFrame(reader);

  if (opened === null) {
    return;
  }

  const deadlineMs = options.clock.now() + options.startWaitMs;

  const guest = await connectAsNixie(opened.hello, options, deadlineMs);

  if (guest === null) {
    return;
  }

  if (opened.rest.byteLength > 0) {
    guest.socket.write(opened.rest);
  }

  const forwarded = forwardInput(reader, guest.socket);

  await options.write(guest.first);
  await Promise.race([forwarded, writeOutput(guest.socket, options.write)]);

  guest.socket.destroy();
}

type InputChunk =
  | { readonly done: true; readonly value?: Uint8Array | undefined }
  | { readonly done: false; readonly value: Uint8Array };

interface InputReader {
  readonly read: () => Promise<InputChunk>;
}

interface FirstFrame {
  readonly hello: Uint8Array;
  readonly rest: Uint8Array;
}

// A hello is a few names. A longer first frame is no hello.
const MAX_HELLO_BYTES = 64 * 1024;

async function readFirstFrame(reader: InputReader): Promise<FirstFrame | null> {
  let held = Buffer.alloc(0);

  for (;;) {
    const size = held.byteLength < FRAME_HEADER_BYTES ? null : held.readUInt32BE(0);

    if (size !== null && size > MAX_HELLO_BYTES) {
      throw new Error('the first frame is no hello');
    }

    if (size !== null && held.byteLength >= FRAME_HEADER_BYTES + size) {
      return {
        hello: held.subarray(0, FRAME_HEADER_BYTES + size),
        rest: held.subarray(FRAME_HEADER_BYTES + size),
      };
    }

    const chunk = await reader.read();

    if (chunk.done) {
      return null;
    }

    held = Buffer.concat([held, chunk.value]);
  }
}

interface GreetedGuest {
  readonly socket: Socket;

  // the first bytes of its answer to the hello
  readonly first: Uint8Array;
}

async function connectAsNixie(
  hello: Uint8Array,
  options: BridgeOptions,
  deadlineMs: number,
): Promise<GreetedGuest | null> {
  const startGuest = options.startGuest;

  for (;;) {
    const socket =
      startGuest === null
        ? await openSocket(options.socketPath)
        : await openGuest(options, startGuest, deadlineMs);

    if (socket === null) {
      return null;
    }

    socket.write(hello);

    const first = await readFirstBytes(socket);

    if (first !== null) {
      return { socket, first };
    }

    if (startGuest === null) {
      return null;
    }

    if (options.clock.now() >= deadlineMs) {
      throw new Error('the guest ended at each hello');
    }
  }
}

// Null when nothing listens there.
function openSocket(path: string): Promise<Socket | null> {
  const opened = Promise.withResolvers<Socket | null>();
  const socket = connect({ path });

  // nothing is read before the first look at what the guest sends
  socket.pause();

  socket.once('connect', () => {
    opened.resolve(socket);
  });

  socket.on('error', () => {
    socket.destroy();
    opened.resolve(null);
  });

  return opened.promise;
}

const RETRY_MS = 50;

async function openGuest(
  options: BridgeOptions,
  startGuest: () => void,
  deadlineMs: number,
): Promise<Socket> {
  const locked = await withFileLock(
    options.lockPath,
    async () => {
      const running = await openSocket(options.socketPath);

      if (running !== null) {
        return running;
      }

      startGuest();

      while (options.clock.now() < deadlineMs) {
        await options.clock.sleep(RETRY_MS);

        const started = await openSocket(options.socketPath);

        if (started !== null) {
          return started;
        }
      }

      return null;
    },
    { waitMs: Math.max(0, deadlineMs - options.clock.now()) },
  );

  if (locked.kind === 'busy' || locked.value === null) {
    throw new Error('the guest did not start in time');
  }

  return locked.value;
}

function readFirstBytes(socket: Socket): Promise<Uint8Array | null> {
  const read = Promise.withResolvers<Uint8Array | null>();

  const onData = (bytes: Uint8Array): void => {
    socket.pause();
    socket.off('close', onClose);
    read.resolve(bytes);
  };

  const onClose = (): void => {
    socket.off('data', onData);
    read.resolve(null);
  };

  socket.once('data', onData);
  socket.once('close', onClose);
  socket.resume();

  return read.promise;
}

async function forwardInput(reader: InputReader, socket: Socket): Promise<void> {
  for (;;) {
    const chunk = await reader.read();

    if (chunk.done || !socket.writable) {
      return;
    }

    const isTaken = socket.write(chunk.value);

    if (!isTaken) {
      await waitForRoom(socket);
    }
  }
}

function waitForRoom(socket: Socket): Promise<void> {
  const room = Promise.withResolvers<void>();

  const settle = (): void => {
    socket.off('drain', settle);
    socket.off('close', settle);
    room.resolve();
  };

  socket.on('drain', settle);
  socket.on('close', settle);

  return room.promise;
}

async function writeOutput(socket: Socket, write: BridgeOptions['write']): Promise<void> {
  // the socket gives the next bytes only once these are written
  for await (const bytes of socket) {
    if (!(bytes instanceof Uint8Array)) {
      return;
    }

    await write(bytes);
  }
}
