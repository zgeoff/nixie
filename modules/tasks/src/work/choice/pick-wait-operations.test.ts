import { expect, test } from 'bun:test';
import { pickWaitOperations } from './pick-wait-operations.ts';

test.each([
  { actions: null, on: 'mail.arrived', picked: {} },
  {
    actions: ['mail.arrived'],
    on: 'mail.arrived',
    picked: { operations: ['mail.arrived', 'time.at', 'time.repeats'] },
  },
  { actions: ['web'], on: 'mail.arrived', picked: { operations: ['time.at', 'time.repeats'] } },
  { actions: ['web'], on: 'time.at', picked: { operations: ['time.at', 'time.repeats'] } },
])('it lets a task given $actions wait for $on with $picked', (row) => {
  const time = { area: 'time', triggers: ['time.at', 'time.repeats'] };

  expect(pickWaitOperations(row.actions, row.on, time)).toStrictEqual(row.picked);
});
