import { expect, test } from 'bun:test';
import { pickWaitOperations } from './pick-wait-operations.ts';

test.each([
  { actions: null, picked: {} },
  { actions: ['mail.arrived'], picked: { operations: ['time.at', 'mail.arrived'] } },
  { actions: ['mail'], picked: { operations: ['time.at', 'mail.arrived', 'mail.sent'] } },
  { actions: ['web'], picked: { operations: ['time.at'] } },
])('it lets a task given $actions wait for $picked', (row) => {
  const triggers = ['time.at', 'mail.arrived', 'mail.sent', 'door.opened'];

  expect(pickWaitOperations(row.actions, triggers, { area: 'time' })).toStrictEqual(row.picked);
});
