import type { Socket } from 'node:net';

export interface SocketReader {
  // The bytes up to the mark, which it leaves out, or null when the socket ended or sent more than
  // the limit first.
  readonly readUntil: (mark: string, limitBytes: number) => Promise<Buffer | null>;

  // Exactly this many bytes, or null when the socket ended first.
  readonly readBytes: (count: number) => Promise<Buffer | null>;

  // What arrived past the last read. The reader is over, and the socket is its caller's.
  readonly release: () => Buffer;
}

// Reads a socket in parts, and holds no more of it than one read asks for and one chunk past that.
export function createSocketReader(socket: Socket): SocketReader {
  const held: { bytes: Buffer; isOver: boolean; wake: () => void } = {
    bytes: Buffer.alloc(0),
    isOver: false,
    wake: () => {},
  };

  const onData = (chunk: Buffer): void => {
    held.bytes = Buffer.concat([held.bytes, chunk]);

    socket.pause();
    held.wake();
  };

  const onOver = (): void => {
    held.isOver = true;

    held.wake();
  };

  socket.on('data', onData);
  socket.once('end', onOver);
  socket.once('close', onOver);
  socket.pause();

  // Waits for more bytes, and answers false once there will be none.
  const waitForMore = async (): Promise<boolean> => {
    if (held.isOver || socket.destroyed) {
      return false;
    }

    const more = Promise.withResolvers<undefined>();

    held.wake = () => {
      more.resolve(undefined);
    };

    const before = held.bytes.byteLength;

    socket.resume();

    await more.promise;

    return held.bytes.byteLength > before;
  };

  const take = (count: number, skip: number): Buffer => {
    const taken = held.bytes.subarray(0, count);

    held.bytes = held.bytes.subarray(count + skip);

    return taken;
  };

  return {
    readUntil: async (mark, limitBytes) => {
      let end = held.bytes.indexOf(mark);
      let hasMore = true;

      while (end === -1 && hasMore && held.bytes.byteLength <= limitBytes) {
        hasMore = await waitForMore();

        end = held.bytes.indexOf(mark);
      }

      return end === -1 || end > limitBytes ? null : take(end, mark.length);
    },
    readBytes: async (count) => {
      let hasMore = true;

      while (hasMore && held.bytes.byteLength < count) {
        hasMore = await waitForMore();
      }

      return held.bytes.byteLength < count ? null : take(count, 0);
    },
    release: () => {
      socket.off('data', onData);
      socket.off('end', onOver);
      socket.off('close', onOver);

      return held.bytes;
    },
  };
}
