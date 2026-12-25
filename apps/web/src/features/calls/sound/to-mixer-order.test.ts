import { expect, test } from 'bun:test';
import { toMixerOrder } from './to-mixer-order.ts';

test.each([
  ['ready', 'ready'],
  ['heard', 'heard'],
  ['response:4', { kind: 'response', reply: 4 }],
  ['finished:12', { kind: 'finished', reply: 12 }],
  ['response:', null],
  ['response:4x', null],
  ['mute', null],
] as const)('it reads the signal %s as the order %j', (signal, order) => {
  expect(toMixerOrder(signal)).toStrictEqual(order);
});
