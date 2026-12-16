import { expect, test } from 'bun:test';
import { encodeFrame } from './encode-frame.ts';
import { FrameTooLargeError } from './frame-too-large-error.ts';
import { makeFrameDecoder } from './make-frame-decoder.ts';

function setupTest(maxMessageBytes: number) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const decode = makeFrameDecoder(maxMessageBytes);

  return {
    decode,
    encode: (text: string) => encodeFrame(encoder.encode(text)),
    decodeText: (chunk: Uint8Array) => decode(chunk).map((message) => decoder.decode(message)),
  };
}

test('it returns each message whole when the transport splits and joins frames', () => {
  const ctx = setupTest(64);

  const stream = new Uint8Array([
    ...ctx.encode('first'),
    ...ctx.encode(''),
    ...ctx.encode('third message'),
  ]);

  const chunks = [stream.slice(0, 3), stream.slice(3, 11), stream.slice(11)];

  expect(chunks.flatMap((chunk) => ctx.decodeText(chunk))).toStrictEqual([
    'first',
    '',
    'third message',
  ]);
});

test('it refuses a frame past the limit at its header', () => {
  const ctx = setupTest(4);
  const header = ctx.encode('too long').slice(0, 4);

  expect(() => ctx.decode(header)).toThrow(new FrameTooLargeError(8, 4));
});

test('it keeps a partial frame until the rest arrives', () => {
  const ctx = setupTest(64);
  const frame = ctx.encode('whole');

  expect([ctx.decodeText(frame.slice(0, 6)), ctx.decodeText(frame.slice(6))]).toStrictEqual([
    [],
    ['whole'],
  ]);
});
