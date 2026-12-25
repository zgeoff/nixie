import { expect, test } from 'bun:test';
import { fromGuestMessage } from '../from-guest-message.ts';
import { toGuestMessage } from '../to-guest-message.ts';
import { encodeMessage } from './encode-message.ts';
import { encodeScreenBytes } from './encode-screen-bytes.ts';
import { parseFrame } from './parse-frame.ts';

test('it gives the bytes of the screen back as they went in', () => {
  const frame = encodeScreenBytes(Uint8Array.of(123, 0, 7));

  expect(parseFrame(frame, fromGuestMessage)).toStrictEqual({
    kind: 'screen',
    bytes: Uint8Array.of(123, 0, 7),
  });
});

test('it reads a request with its page and its control', () => {
  const message = {
    kind: 'ask',
    id: 3,
    ask: {
      kind: 'click',
      tab: 't2',
      page: 7,
      control: 'E4',
      expect: {
        role: 'button',
        name: 'Water',
        address: null,
        isPlainLink: false,
        frame: 'https://garden.example/',
        pageAddress: 'https://garden.example/',
      },
      withPicture: true,
    },
  } as const;

  expect(parseFrame(encodeMessage(message), toGuestMessage)).toStrictEqual({
    kind: 'message',
    message,
  });
});

test('it throws on a message with a field that nobody knows', () => {
  const frame = new TextEncoder().encode('{"kind":"watch-ended","extra":1}');

  expect(() => parseFrame(frame, fromGuestMessage)).toThrow();
});
