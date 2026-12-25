import { expect, test } from 'bun:test';
import { formatNotice } from './format-notice.ts';

test.each([
  {
    notice: { kind: 'scheduled', name: 'Water the ferns', startsWhen: 'every day at 09:00' },
    text: 'Scheduled: Water the ferns, every day at 09:00',
  },
  {
    notice: { kind: 'changed', name: 'Water the ferns', startsWhen: null },
    text: 'Changed: Water the ferns, which nothing starts by itself now',
  },
  {
    notice: { kind: 'removed', name: 'Water the ferns', startsWhen: null },
    text: 'Stopped: Water the ferns',
  },
] as const)('it says what nixie changed: $text', (row) => {
  expect(formatNotice(row.notice)).toBe(row.text);
});
