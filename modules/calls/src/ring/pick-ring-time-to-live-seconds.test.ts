import { expect, test } from 'bun:test';
import { pickRingTimeToLiveSeconds } from './pick-ring-time-to-live-seconds';

test.each([
  {
    name: '45 s for a ring with 45 s left',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    check: { kind: 'send', timeToLiveSeconds: 45 },
  },
  {
    name: '1 s for a ring with 200 ms left',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 200,
    check: { kind: 'send', timeToLiveSeconds: 1 },
  },
  {
    name: 'a hold as not ringing for a ring whose time is up',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 0,
    check: { kind: 'hold', reason: 'not_ringing' },
  },
  {
    name: 'a hold as do_not_disturb while do not disturb is on',
    state: 'ringing',
    isDoNotDisturbOn: true,
    leftMs: 45_000,
    check: { kind: 'hold', reason: 'do_not_disturb' },
  },
  {
    name: 'a hold as do_not_disturb while do not disturb is on for a ring a device answered',
    state: 'connecting',
    isDoNotDisturbOn: true,
    leftMs: 45_000,
    check: { kind: 'hold', reason: 'do_not_disturb' },
  },
  {
    name: 'a hold as not ringing for a ring a device answered',
    state: 'connecting',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    check: { kind: 'hold', reason: 'not_ringing' },
  },
  {
    name: 'a hold as not ringing for a ring that ended',
    state: 'ended',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    check: { kind: 'hold', reason: 'not_ringing' },
  },
] as const)('it picks $name', (row) => {
  expect(
    pickRingTimeToLiveSeconds({
      state: row.state,
      isDoNotDisturbOn: row.isDoNotDisturbOn,
      leftMs: row.leftMs,
    }),
  ).toStrictEqual(row.check);
});
