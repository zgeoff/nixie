import { expect, test } from 'bun:test';
import { pickRingTimeToLiveSeconds } from './pick-ring-time-to-live-seconds';

test.each([
  {
    name: '45 for a ring with 45 s left',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    seconds: 45,
  },
  {
    name: '1 for a ring with 200 ms left',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 200,
    seconds: 1,
  },
  {
    name: 'null for a ring whose time is up',
    state: 'ringing',
    isDoNotDisturbOn: false,
    leftMs: 0,
    seconds: null,
  },
  {
    name: 'null while do not disturb is on',
    state: 'ringing',
    isDoNotDisturbOn: true,
    leftMs: 45_000,
    seconds: null,
  },
  {
    name: 'null for a ring a device answered',
    state: 'connecting',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    seconds: null,
  },
  {
    name: 'null for a ring that ended',
    state: 'ended',
    isDoNotDisturbOn: false,
    leftMs: 45_000,
    seconds: null,
  },
] as const)('it picks $name', (row) => {
  expect(
    pickRingTimeToLiveSeconds({
      state: row.state,
      isDoNotDisturbOn: row.isDoNotDisturbOn,
      leftMs: row.leftMs,
    }),
  ).toBe(row.seconds);
});
