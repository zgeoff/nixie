import { expect, test } from 'bun:test';
import { isThisMachineAlone } from './is-this-machine-alone.ts';

test.each([
  ['127.0.0.1', true],
  ['127.8.0.1', true],
  ['::1', true],
  ['0:0:0:0:0:0:0:1', true],
  ['0.0.0.0', false],
  ['::', false],
  ['192.0.2.7', false],
  ['::ffff:127.0.0.1', false],
])('it answers for %s: %p', (address, isAlone) => {
  expect(isThisMachineAlone(address)).toBe(isAlone);
});
