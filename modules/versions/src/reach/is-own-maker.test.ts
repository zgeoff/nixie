import { expect, test } from 'bun:test';
import { isOwnMaker } from './is-own-maker.ts';
import type { Reach } from './types.ts';

test.each([
  ['the user', { kind: 'every' }, null, true],
  ['the agent that wrote it', { kind: 'agent', agentID: 'a' }, 'a', true],
  ['another agent', { kind: 'agent', agentID: 'a' }, 'b', false],
  ['any agent when none wrote it', { kind: 'agent', agentID: 'a' }, null, false],
] as const satisfies readonly (readonly [string, Reach, string | null, boolean])[])(
  'it tells whether an item is own for %s',
  (_name, reach, maker, expected) => {
    expect(isOwnMaker(reach, maker)).toBe(expected);
  },
);
