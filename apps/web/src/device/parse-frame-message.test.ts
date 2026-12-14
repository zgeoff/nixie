import { expect, test } from 'bun:test';
import { parseFrameMessage } from './parse-frame-message';

test('#parseFrameMessage reads an event with its data and wake', () => {
  expect(
    parseFrameMessage({ nixie: true, type: 'event', name: 'touched', data: { x: 1 }, wake: true }),
  ).toStrictEqual({
    status: 'message',
    message: { type: 'event', name: 'touched', data: { x: 1 }, wake: true },
  });
});

test('#parseFrameMessage reads an event with no data', () => {
  expect(
    parseFrameMessage({ nixie: true, type: 'event', name: 'touched', wake: false }),
  ).toStrictEqual({
    status: 'message',
    message: { type: 'event', name: 'touched', data: undefined, wake: false },
  });
});

test('#parseFrameMessage reads ready and error messages', () => {
  expect([
    parseFrameMessage({ nixie: true, type: 'ready' }),
    parseFrameMessage({ nixie: true, type: 'error', message: 'boom' }),
  ]).toStrictEqual([
    { status: 'message', message: { type: 'ready' } },
    { status: 'message', message: { type: 'error', message: 'boom' } },
  ]);
});

test.each([
  { title: 'text', raw: 'hello' },
  { title: 'null', raw: null },
  { title: 'an object that is not marked as the bridge', raw: { type: 'ready' } },
  { title: 'an unknown type', raw: { nixie: true, type: 'navigate', url: 'https://evil.test' } },
])('#parseFrameMessage ignores $title', (row) => {
  expect(parseFrameMessage(row.raw)).toStrictEqual({ status: 'ignored' });
});

test('#parseFrameMessage refuses an event with a name past 64 characters', () => {
  expect(
    parseFrameMessage({ nixie: true, type: 'event', name: 'x'.repeat(65), wake: false }),
  ).toMatchObject({ status: 'refused' });
});

test('#parseFrameMessage refuses an event with data past 2 KiB', () => {
  expect(
    parseFrameMessage({
      nixie: true,
      type: 'event',
      name: 'touched',
      data: 'x'.repeat(2048),
      wake: false,
    }),
  ).toStrictEqual({ status: 'refused', reason: 'nixie.send data is over 2 KiB' });
});

test('#parseFrameMessage reads a touch message', () => {
  expect(parseFrameMessage({ nixie: true, type: 'touch' })).toStrictEqual({
    status: 'message',
    message: { type: 'touch' },
  });
});

test('#parseFrameMessage reads a data request with its id and URL', () => {
  expect(
    parseFrameMessage({ nixie: true, type: 'data', id: 3, url: 'https://tides.example/today' }),
  ).toStrictEqual({
    status: 'message',
    message: { type: 'data', id: 3, url: 'https://tides.example/today' },
  });
});

test.each([
  [
    'an id that is no whole number',
    { nixie: true, type: 'data', id: 'x', url: 'https://a.example/' },
  ],
  ['an empty URL', { nixie: true, type: 'data', id: 1, url: '' }],
  ['a URL over 2,000 characters', { nixie: true, type: 'data', id: 1, url: 'x'.repeat(2001) }],
])('#parseFrameMessage ignores a data request with %s', (_title, raw) => {
  expect(parseFrameMessage(raw)).toStrictEqual({ status: 'ignored' });
});

test('#parseFrameMessage reads a widget status', () => {
  const inputKey = crypto.randomUUID();
  const status = { nixie: true, type: 'status', inputKey, handlers: ['onInputsChanged'] };

  expect(parseFrameMessage(status)).toStrictEqual({
    status: 'message',
    message: { type: 'status', inputKey, handlers: ['onInputsChanged'] },
  });
});

test.each([
  ['an unknown handler', { handlers: ['onInputs'] }],
  ['a malformed input ID', { inputKey: 'not-an-id' }],
])('#parseFrameMessage ignores a status with %s', (_title, invalid) => {
  const status = {
    nixie: true,
    type: 'status',
    inputKey: crypto.randomUUID(),
    handlers: [],
    ...invalid,
  };

  expect(parseFrameMessage(status)).toStrictEqual({ status: 'ignored' });
});
