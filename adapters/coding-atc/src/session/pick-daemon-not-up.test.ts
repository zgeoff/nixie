import { expect, test } from 'bun:test';
import { pickDaemonNotUp } from './pick-daemon-not-up.ts';

test.each([
  {
    title: 'every daemon is up',
    daemons: [{ name: 'studio', state: 'up' }],
    reply: null,
  },
  {
    title: 'a daemon is down, which can clear',
    daemons: [{ name: 'studio', state: 'down' }],
    reply: { kind: 'refused', canClear: true, reason: 'daemon_down' },
  },
  {
    title: 'the gateway does not name a daemon',
    daemons: [{ name: 'laptop', state: 'up' }],
    reply: { kind: 'refused', canClear: false, reason: 'daemon_missing' },
  },
  {
    title: 'one of its machines is up',
    daemons: [
      { name: 'studio', state: 'down' },
      { name: 'attic', state: 'up' },
    ],
    reply: null,
  },
  {
    title: 'a daemon that nixie does not use is down',
    daemons: [
      { name: 'studio', state: 'up' },
      { name: 'laptop', state: 'down' },
    ],
    reply: null,
  },
])('it picks the answer when $title', (row) => {
  expect(
    pickDaemonNotUp(row.daemons, [
      { daemon: 'studio', targetID: 'default' },
      { daemon: 'attic', targetID: 'bench' },
    ]),
  ).toStrictEqual(row.reply);
});
