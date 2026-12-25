import { expect, test } from 'bun:test';
import { collectEndlessWaits } from './collect-endless-waits.ts';

test.each([
  ['a wait until a time', { trigger_name: 'post.arrived', owner: 'thread', until_ms: 5000 }],
  [
    'a wait for something that comes once',
    { trigger_name: 'clock.rang', owner: 'thread', until_ms: null },
  ],
  [
    'a wait that an operation set',
    { trigger_name: 'post.arrived', owner: 'asker', until_ms: null },
  ],
  [
    'a wait whose trigger nothing offers',
    { trigger_name: 'yard.dug', owner: 'thread', until_ms: null },
  ],
] as const)('it collects a wait with no end, and leaves out %s', (_case, leftOut) => {
  const endless = { trigger_name: 'post.arrived', owner: 'thread', until_ms: null } as const;

  const waits = collectEndlessWaits(
    [endless, leftOut],
    new Map([
      ['post.arrived', { trigger: {} }],
      ['clock.rang', { trigger: { comesOnce: true as const } }],
    ]),
  );

  expect(waits).toStrictEqual([endless]);
});
