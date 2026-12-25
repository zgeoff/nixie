import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readWholeReminderList } from './read-whole-reminder-list.ts';

test('it reads a page after another until the last one, and keeps their order', async () => {
  const stub = buildStubNixie({
    'reminders.list': {
      reminders: [
        {
          reminderID: 'reminder-2',
          name: 'Kiln',
          note: 'Open the kiln.',
          timing: 'once on Fri 12 Mar 2027 at 08:00 (Europe/Lisbon)',
          state: 'scheduled',
          nextAtMs: 1_800_000_000_000,
          cameAtMs: [],
        },
      ],
      next: 7,
    },
  });

  const first = stub.hold('reminders.list');
  const reading = readWholeReminderList(stub.nixie);

  await waitFor(() => {
    expect(stub.calls).toHaveLength(1);
  });

  const second = stub.hold('reminders.list');

  first.resolve();

  await waitFor(() => {
    expect(stub.calls).toHaveLength(2);
  });

  stub.updateValue('reminders.list', {
    reminders: [
      {
        reminderID: 'reminder-1',
        name: 'Bins',
        note: 'Put the bins out.',
        timing: 'every Tuesday at 19:00 (Europe/Lisbon)',
        state: 'scheduled',
        nextAtMs: 1_800_100_000_000,
        cameAtMs: [],
      },
    ],
    next: null,
  });

  second.resolve();

  const read = await reading;

  expect({
    names: read.map((reminder) => reminder.name),
    inputs: stub.calls.map((call) => call.input),
  }).toStrictEqual({ names: ['Kiln', 'Bins'], inputs: [{}, { after: 7 }] });
});
