import { expect, test } from 'bun:test';
import { pickWaitIssue } from './pick-wait-issue.ts';

test.each([
  { actions: ['web.get'], on: 'mail.arrived', issue: expect.stringContaining('add mail.arrived') },
  { actions: ['mail.arrived'], on: 'mail.arrived', issue: null },
  { actions: [], on: 'time.at', issue: null },
  { actions: null, on: 'mail.arrived', issue: null },

  // Nothing says that it is there, so the wait itself is refused.
  { actions: [], on: 'mail.gone', issue: null },
])('it reads a wait for $on by a task given $actions as $issue', (row) => {
  const facts = { triggers: ['time.at', 'mail.arrived'], time: { area: 'time' } };

  expect(pickWaitIssue(row.actions, row.on, facts)).toStrictEqual(row.issue);
});
