import { expect, test } from 'bun:test';
import type { InputMessage } from '@heynixie/wire/loop';
import { buildCappedResult } from './build-capped-result';

type ResultMessage = Extract<InputMessage, { role: 'result' }>;

test('it returns a result at the cap as it came', () => {
  const message: ResultMessage = {
    role: 'result',
    call: 0,
    isError: false,
    content: [{ type: 'text', text: 'a'.repeat(40) }],
  };

  expect(buildCappedResult(message, { tokens: 10, eventID: 7 })).toBe(message);
});

test('it keeps the head of a text block past the cap and notes where the whole result is', () => {
  const message: ResultMessage = {
    role: 'result',
    call: 0,
    isError: false,
    content: [{ type: 'text', text: 'a'.repeat(100) }],
  };

  expect(buildCappedResult(message, { tokens: 10, eventID: 4521 })).toStrictEqual({
    role: 'result',
    call: 0,
    isError: false,
    content: [
      { type: 'text', text: 'a'.repeat(40) },
      {
        type: 'text',
        text: '[nixie cut the rest of this result: about 15 tokens left out. Event #4521 in the event log holds the whole result.]',
      },
    ],
  });
});

test('it names no event when none holds the whole result', () => {
  const message: ResultMessage = {
    role: 'result',
    call: 0,
    isError: false,
    content: [{ type: 'text', text: 'a'.repeat(100) }],
  };

  const [, note] = buildCappedResult(message, { tokens: 10, eventID: null }).content;

  expect(note).toStrictEqual({
    type: 'text',
    text: '[nixie cut the rest of this result: about 15 tokens left out.]',
  });
});

test('it keeps the closing tag of a fenced block and puts the note after it', () => {
  const open = '<tool-result source="untrusted" fence="f1">';
  const close = '</tool-result fence="f1">';

  const message: ResultMessage = {
    role: 'result',
    call: 0,
    isError: false,
    content: [{ type: 'text', text: [open, 'b'.repeat(100), close].join('\n') }],
  };

  const [head, note] = buildCappedResult(message, { tokens: 20, eventID: 9 }).content;

  expect(head).toStrictEqual({
    type: 'text',
    text: `${open}\n${'b'.repeat(80 - open.length - 1)}\n${close}`,
  });

  expect(note).toMatchObject({ type: 'text', text: expect.stringContaining('Event #9') });
});

test('it leaves an image block and a text block under the cap whole', () => {
  const image = {
    type: 'image',
    mediaType: 'image/png',
    sha256: 'c'.repeat(64),
    bytes: 2048,
  } as const;

  const message: ResultMessage = {
    role: 'result',
    call: 0,
    isError: false,
    content: [{ type: 'text', text: 'a'.repeat(100) }, image, { type: 'text', text: 'short' }],
  };

  expect(buildCappedResult(message, { tokens: 10, eventID: 3 }).content.slice(2)).toStrictEqual([
    image,
    { type: 'text', text: 'short' },
  ]);
});
