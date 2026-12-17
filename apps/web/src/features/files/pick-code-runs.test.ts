import { expect, test } from 'bun:test';
import { pickCodeRuns } from './pick-code-runs.ts';

test('it picks only the code runs among the sources', () => {
  expect(
    pickCodeRuns([
      { sender: 'code', type: 'code-run', id: 'run-1' },
      { sender: 'reminders', type: 'reminder', id: 'reminder-1' },
    ]),
  ).toStrictEqual(['run-1']);
});

test('it picks nothing for a message the owner or the assistant wrote', () => {
  expect(pickCodeRuns([])).toStrictEqual([]);
});
