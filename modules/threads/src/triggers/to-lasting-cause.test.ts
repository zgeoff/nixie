import { expect, test } from 'bun:test';
import { toLastingCause } from './to-lasting-cause.ts';

test.each([
  [
    'the run of the thread',
    [
      { type: 'chores.chore', id: 'c-1' },
      { type: 'threads.thread', id: 'chores/a' },
      { type: 'chores.run', id: 'r-1' },
    ],
    [
      { type: 'chores.chore', id: 'c-1' },
      { type: 'threads.thread', id: 'chores/a' },
    ],
  ],
  [
    'the run and not what another feature names',
    [
      { type: 'threads.thread', id: 'chores/a' },
      { type: 'chores.run', id: 'r-1' },
      { type: 'devices.session', id: 's-1' },
    ],
    [
      { type: 'threads.thread', id: 'chores/a' },
      { type: 'devices.session', id: 's-1' },
    ],
  ],
  [
    'nothing of what the thread itself is for',
    [
      { type: 'threads.thread', id: 'chores/a' },
      { type: 'chores.chore', id: 'c-1' },
    ],
    [
      { type: 'threads.thread', id: 'chores/a' },
      { type: 'chores.chore', id: 'c-1' },
    ],
  ],
])('it leaves out %s', (_case, cause, lasting) => {
  const own = {
    thread_id: 'chores/a',
    feature: 'chores',
    cause: '[{"type":"chores.chore","id":"c-1"}]',
  };

  expect(toLastingCause(cause, own)).toStrictEqual(lasting);
});
