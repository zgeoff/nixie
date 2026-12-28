import { expect, test } from 'bun:test';
import { buildTimerReferences } from './build-timer-references.ts';

test.each([
  ['undefined', undefined],
  ['an empty list', []],
])('it gives no references when the timer serves no subject, given %s', (_case, subjects) => {
  expect(buildTimerReferences(subjects)).toStrictEqual([]);
});

test('it records each subject the timer serves', () => {
  const references = buildTimerReferences([
    { type: 'garden.bed', id: 'a1' },
    { type: 'garden.season', id: 's1' },
  ]);

  expect(references).toStrictEqual([
    { role: 'serves', target: { type: 'garden.bed', id: 'a1' } },
    { role: 'serves', target: { type: 'garden.season', id: 's1' } },
  ]);
});
