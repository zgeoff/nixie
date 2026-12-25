import { expect, test } from 'bun:test';
import { collectDesktopPIDs } from './collect-desktop-pids.ts';

test('it collects the processes of the desktop accounts and of no other account', () => {
  const pids = collectDesktopPIDs(
    [
      { pid: 11, uid: 0, argv: ['bun', '/app/computer.js'] },
      { pid: 12, uid: 1001, argv: ['chrome'] },
      { pid: 13, uid: 1002, argv: ['bash', '-l'] },
      { pid: 14, uid: 1003, argv: ['Xvfb', ':99'] },
    ],
    [1001, 1003],
  );

  expect(pids).toStrictEqual([12, 14]);
});
