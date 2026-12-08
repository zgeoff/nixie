import { expect, test } from 'bun:test';
import { pickUnreachedRing } from './pick-unreached-ring';

test.each([
  {
    name: 'ringing for a call a device answered first',
    state: 'connecting',
    isDoNotDisturbOn: false,
    result: { kind: 'ringing', callID: 'cq4t7w' },
  },
  {
    name: 'ringing for a call that went live first',
    state: 'live',
    isDoNotDisturbOn: false,
    result: { kind: 'ringing', callID: 'cq4t7w' },
  },
  {
    name: 'no_device for a call that ended',
    state: 'ended',
    isDoNotDisturbOn: false,
    result: { kind: 'refused', refusal: 'no_device' },
  },
  {
    name: 'do_not_disturb for a call that ended while do not disturb is on',
    state: 'ended',
    isDoNotDisturbOn: true,
    result: { kind: 'refused', refusal: 'do_not_disturb' },
  },
] as const)('it answers $name', (row) => {
  expect(
    pickUnreachedRing({
      callID: 'cq4t7w',
      state: row.state,
      isDoNotDisturbOn: row.isDoNotDisturbOn,
    }),
  ).toStrictEqual(row.result);
});
