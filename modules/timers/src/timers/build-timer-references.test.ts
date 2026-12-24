import { expect, test } from 'bun:test';
import { buildTimerReferences } from './build-timer-references.ts';

test.each([
  ['undefined', undefined],
  ['an empty list', []],
])('it gives no references when the timer serves no subject, given %s', (_case, copies) => {
  expect(buildTimerReferences(copies)).toStrictEqual([]);
});

test('it copies each subject the timer serves', () => {
  const references = buildTimerReferences([
    { type: 'garden.bed', id: 'a1' },
    { type: 'garden.season', id: 's1' },
  ]);

  expect(references).toStrictEqual([
    { role: 'copies', target: { type: 'garden.bed', id: 'a1' } },
    { role: 'copies', target: { type: 'garden.season', id: 's1' } },
  ]);
});
