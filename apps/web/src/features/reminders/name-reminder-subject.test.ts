import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameReminderSubject } from './name-reminder-subject.ts';

function setupTest() {
  const kiln = {
    reminderID: 'reminder-2',
    name: 'Kiln',
    note: 'Open the kiln',
    timing: 'once on Fri 12 Mar 2027 at 08:00 (Europe/Lisbon)',
    state: 'scheduled' as const,
    nextAtMs: null,
    cameAtMs: [],
  };

  const bins = { ...kiln, reminderID: 'reminder-1', name: 'Bins' };
  const first = buildStubNixie({ 'reminders.list': { reminders: [kiln], next: 7 } });
  const second = buildStubNixie({ 'reminders.list': { reminders: [bins], next: null } });

  // Two pages of one reminder each.
  const read: ReadAct = (operation, input) => {
    const stub = 'after' in input ? second : first;

    return runRead(stub.nixie, operation, input);
  };

  return { read };
}

test.each([
  { title: 'by its name', id: 'reminder-2', expected: 'the reminder “Kiln”' },
  { title: 'on a later page of the list', id: 'reminder-1', expected: 'the reminder “Bins”' },
  { title: 'as null once the list holds it no more', id: 'gone', expected: null },
])('it names a reminder $title', async (row) => {
  const ctx = setupTest();

  await expect(
    nameReminderSubject({ type: 'reminders.reminder', id: row.id }, ctx.read),
  ).resolves.toBe(row.expected);
});
