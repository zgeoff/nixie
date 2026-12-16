import { expect, test } from 'bun:test';
import { parseRelayFrame } from './parse-relay-frame.ts';
import type { RelayFrame } from './types.ts';

test.each<[string, RelayFrame]>([
  ['a ready frame', { type: 'ready' }],
  ['an open frame', { type: 'open', id: 0 }],
  ['a data frame', { type: 'data', id: 2, data: 'cGVhcw==' }],
  ['an end frame', { type: 'end', id: 2 }],
  ['a close frame', { type: 'close', id: 2 }],
])('it reads %s', (_name, frame) => {
  expect(parseRelayFrame(frame)).toStrictEqual(frame);
});

test.each<[string, unknown]>([
  ['a negative id', { type: 'open', id: -1 }],
  ['a fractional id', { type: 'close', id: 1.5 }],
  ['data that is not text', { type: 'data', id: 1, data: 7 }],
  ['an unknown type', { type: 'listen', id: 1 }],
  ['a string', 'ready'],
  ['null', null],
])('it refuses %s', (_name, value) => {
  expect(parseRelayFrame(value)).toBeNull();
});
