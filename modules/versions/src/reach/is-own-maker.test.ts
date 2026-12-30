import { expect, test } from 'bun:test';
import { isOwnMaker } from './is-own-maker.ts';
import type { Reach } from './types.ts';

test.each([
  ['the user', { kind: 'every' }, 'juniper', true],
  ['an agent over its own', { kind: 'agent', agentID: 'a', makers: { only: 'a' } }, 'a', true],
  ['an agent over another', { kind: 'agent', agentID: 'a', makers: { only: 'a' } }, 'b', false],
  [
    'the original agent over what no agent made',
    { kind: 'agent', agentID: 'o', makers: { except: ['b'] } },
    'user',
    true,
  ],
  [
    'the original agent over another agent',
    { kind: 'agent', agentID: 'o', makers: { except: ['b'] } },
    'b',
    false,
  ],
] as const satisfies readonly (readonly [string, Reach, string, boolean])[])(
  'it tells whether an item is own for %s',
  (_name, reach, maker, expected) => {
    expect(isOwnMaker(reach, maker)).toBe(expected);
  },
);
