import { expect, test } from 'bun:test';
import { pickCheckResult } from './pick-check-result.ts';

test('it takes words as proof that the call arrived, and gives them as what came of it', () => {
  const reply = {
    kind: 'done',
    text: 'Order 7',
    pictures: [],
    leftOut: 0,
    isBlank: false,
  } as const;

  expect(pickCheckResult(reply, false)).toStrictEqual({
    kind: 'landed',
    sent: { text: 'Order 7', staged: [] },
  });
});

test('it gives the data of a check as text', () => {
  const reply = {
    kind: 'done',
    text: '',
    data: { order: 7 },
    pictures: [],
    leftOut: 0,
    isBlank: false,
  } as const;

  expect(pickCheckResult(reply, false)).toStrictEqual({
    kind: 'landed',
    sent: { text: '{"order":7}', staged: [] },
  });
});

test('it cannot tell whether the call arrived from text alone when the tool lists an output form', () => {
  const reply = {
    kind: 'done',
    text: 'Order 7',
    pictures: [],
    leftOut: 0,
    isBlank: false,
  } as const;

  expect(pickCheckResult(reply, true)).toStrictEqual({ kind: 'unknown' });
});

test.each([
  ['holds nothing', 'missing', [], 0],
  ['holds pictures alone', 'unknown', [{ mediaType: 'image/png', bytes: new Uint8Array([1]) }], 0],
  ['holds only parts that nixie can not read', 'unknown', [], 1],
] as const)('it says of an answer that %s: %s', (_name, kind, pictures, leftOut) => {
  const reply = { kind: 'done', text: ' ', pictures, leftOut, isBlank: true } as const;

  expect(pickCheckResult(reply, false)).toStrictEqual({ kind });
});
