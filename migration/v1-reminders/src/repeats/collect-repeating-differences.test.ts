import { expect, test } from 'bun:test';
import type { StagedEvent } from '../types.ts';
import { collectRepeatingDifferences } from './collect-repeating-differences.ts';

function setupTest() {
  const set: StagedEvent = {
    eventID: 'event-1',
    kind: 'reminders.set',
    atMs: 1000,
    actorID: 'assistant-1',
    subject: { type: 'reminders.reminder', id: 'reminder-1' },
    shortID: 'aa2',
    references: [],
    origin: 'imported',
    payload: { name: 'Ferns', note: 'Water the ferns' },
  };

  const edited: StagedEvent = { ...set, kind: 'reminders.edited', atMs: 9000, origin: 'live' };

  const repeat: StagedEvent = {
    ...edited,
    kind: 'timers.repeat-set',
    subject: { type: 'timers.repeat', id: 'reminders/reminder-1' },
  };

  return { set, edited, repeat };
}

test('it finds nothing for one edit that keeps the words, and one repeat', () => {
  const ctx = setupTest();

  expect(
    collectRepeatingDifferences({
      imported: [ctx.set],
      converted: [ctx.edited],
      repeats: [ctx.repeat],
    }),
  ).toStrictEqual([]);
});

test('it reports a reminder that the conversion set no repeat for', () => {
  const ctx = setupTest();

  expect(
    collectRepeatingDifferences({ imported: [ctx.set], converted: [], repeats: [] }),
  ).toStrictEqual([
    'has [] from the conversion, expected [reminders.edited]',
    'has 0 repeats on the timers, expected 1',
  ]);
});

test('it reports a reminder whose words the conversion changed', () => {
  const ctx = setupTest();
  const edited = { ...ctx.edited, payload: { name: 'Ferns', note: 'Water the moss' } };

  expect(
    collectRepeatingDifferences({
      imported: [ctx.set],
      converted: [edited],
      repeats: [ctx.repeat],
    }),
  ).toStrictEqual(['its reminders.edited differs from v1 in payload']);
});
