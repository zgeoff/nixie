import { expect, test } from 'bun:test';
import { pickForgetTarget } from './pick-forget-target.ts';

test.each([
  [{ messageID: 'plum' }, { kind: 'message', messageID: 'plum' }],
  [{ actionID: 'dig' }, { kind: 'call', actionID: 'dig' }],
] as const)('it reads %p as %p', (input, target) => {
  expect(pickForgetTarget(input)).toStrictEqual(target);
});
