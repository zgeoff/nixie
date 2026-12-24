import { expect, test } from 'bun:test';
import { collectLeftoverPIDs } from './collect-leftover-pids.ts';

test.each([
  {
    name: 'an earlier guest that runs the same command',
    process: { pid: 12, uid: 0, argv: ['bun', '/app/computer.js'] },
    pids: [12],
  },
  {
    name: 'a display that outlived its guest',
    process: { pid: 13, uid: 1003, argv: ['Xvfb', ':99'] },
    pids: [13],
  },
  {
    name: 'a browser that outlived its guest',
    process: { pid: 14, uid: 1001, argv: ['chrome'] },
    pids: [14],
  },
  {
    name: 'nothing for another command of the same account',
    process: { pid: 15, uid: 0, argv: ['cat', '/etc/hostname'] },
    pids: [],
  },
  {
    name: "nothing for the same command under an account other than the guest's",
    process: { pid: 16, uid: 1002, argv: ['bun', '/app/computer.js'] },
    pids: [],
  },
])('it collects $name', (row) => {
  const guest = { pid: 70, desktopUIDs: [1001, 1003] };
  const own = { pid: 70, uid: 0, argv: ['bun', '/app/computer.js'] };

  expect(collectLeftoverPIDs([row.process, own], guest)).toStrictEqual(row.pids);
});
