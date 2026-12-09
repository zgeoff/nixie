import type { Socket } from 'node:net';
import { deserialize, serialize } from 'node:v8';

// A frame is a 4-byte big-endian length, then the value in the structured clone format, which keeps
// `undefined`, bigint and byte arrays that JSON would lose.
export function makeFrameReader(onFrame: (value: unknown) => void): (chunk: Buffer) => void {
  let pending = Buffer.alloc(0);

  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);

    while (pending.length >= 4) {
      const length = pending.readUInt32BE(0);

      if (pending.length < 4 + length) {
        return;
      }

      const body = pending.subarray(4, 4 + length);
      pending = pending.subarray(4 + length);
      onFrame(deserialize(body));
    }
  };
}

export function writeFrame(socket: Socket, value: unknown): void {
  const body = serialize(value);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length, 0);
  socket.write(Buffer.concat([header, body]));
}
