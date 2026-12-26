import { expect, test } from 'bun:test';
import { pickContentRefusal } from './pick-content-refusal.ts';

test.each([
  { subject: 'owner' as const, limit: 2000 },
  { subject: 'shared' as const, limit: 2000 },
  { subject: 'self' as const, limit: 6000 },
])('it takes a text of $limit emoji for $subject, and refuses one more', (row) => {
  const content = { gist: 'g', topic: 't', triggers: [], untilMs: null, subject: row.subject };
  const options = { nowMs: 0, pointsToNote: false };

  expect([
    pickContentRefusal({ ...content, text: '🌧'.repeat(row.limit) }, options),
    pickContentRefusal({ ...content, text: '🌧'.repeat(row.limit + 1) }, options),
  ]).toStrictEqual([
    null,
    {
      kind: 'text-too-long',
      message: `text is 1 characters over. Shorten it to at most ${row.limit} for subject ${row.subject}.`,
    },
  ]);
});
