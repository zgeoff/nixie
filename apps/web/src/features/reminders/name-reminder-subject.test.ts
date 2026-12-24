import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameReminderSubject } from './name-reminder-subject.ts';

function setupTest(name: string | null) {
  const stub = buildStubNixie({
    'reminders.list': {
      reminders: [
        {
          reminderID: 'reminder-1',
          name,
          note: null,
          timing: null,
          state: 'scheduled',
          nextAtMs: null,
          cameAtMs: [],
        },
      ],
      next: null,
    },
  });

  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);

  return { read };
}

test.each([
  { title: 'by its name', name: 'Bins', id: 'reminder-1', expected: 'the reminder “Bins”' },
  { title: 'as null when its record is damaged', name: null, id: 'reminder-1', expected: null },
  { title: 'as null once the list holds it no more', name: 'Bins', id: 'gone', expected: null },
])('it names a reminder $title', async (row) => {
  const ctx = setupTest(row.name);

  await expect(
    nameReminderSubject({ type: 'reminders.reminder', id: row.id }, ctx.read),
  ).resolves.toBe(row.expected);
});
