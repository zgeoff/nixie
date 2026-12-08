import { expect, test } from 'bun:test';
import { pickUnreachedRing } from './pick-unreached-ring';

test.each([
  {
    name: 'ringing for a call a device answered first',
    state: 'connecting',
    hold: null,
    result: { kind: 'ringing', callID: 'cq4t7w' },
  },
  {
    name: 'ringing for a call that went live first',
    state: 'live',
    hold: null,
    result: { kind: 'ringing', callID: 'cq4t7w' },
  },
  {
    name: 'ringing for a call a device answered while do not disturb held the push',
    state: 'connecting',
    hold: 'do_not_disturb',
    result: { kind: 'ringing', callID: 'cq4t7w' },
  },
  {
    name: 'no_device for a call whose push no device took',
    state: 'ended',
    hold: null,
    result: { kind: 'refused', refusal: 'no_device' },
  },
  {
    name: 'no_device for a call that ended before its push',
    state: 'ended',
    hold: 'not_ringing',
    result: { kind: 'refused', refusal: 'no_device' },
  },
  {
    name: 'do_not_disturb for a call whose push do not disturb held',
    state: 'ended',
    hold: 'do_not_disturb',
    result: { kind: 'refused', refusal: 'do_not_disturb' },
  },
] as const)('it answers $name', (row) => {
  expect(pickUnreachedRing({ callID: 'cq4t7w', state: row.state, hold: row.hold })).toStrictEqual(
    row.result,
  );
});
