import { expect, test } from 'bun:test';
import { pickExecExit } from './pick-exec-exit.ts';

test.each([
  ['an exit of 0 with no stop', 0, [], { code: 0, signal: null }],
  ['an exit of 15 with no stop', 15, [], { code: 15, signal: null }],
  ['an exit of 143 with no stop', 143, [], { code: 143, signal: null }],
  ['the launcher code of SIGTERM after a stop', 15, ['SIGTERM'], { code: null, signal: 'SIGTERM' }],
  ['the shell code of SIGTERM after a stop', 143, ['SIGTERM'], { code: null, signal: 'SIGTERM' }],
  [
    'the code of SIGKILL after the grace',
    9,
    ['SIGTERM', 'SIGKILL'],
    { code: null, signal: 'SIGKILL' },
  ],
  ['an exit of 1 after a stop', 1, ['SIGTERM'], { code: 1, signal: null }],
])('it reads %s', (_name, code, sent, exit) => {
  expect(pickExecExit(code, sent)).toStrictEqual(exit);
});
