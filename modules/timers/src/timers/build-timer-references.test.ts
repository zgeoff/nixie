import { expect, test } from 'bun:test';
import { buildTimerReferences } from './build-timer-references.ts';

test.each([
  ['undefined', undefined],
  ['null', null],
])('it gives no references when the timer serves no subject, given %s', (_case, copies) => {
  expect(buildTimerReferences(copies)).toStrictEqual([]);
});

test('it names the served subject as a copy', () => {
  expect(buildTimerReferences({ type: 'garden.bed', id: 'a1' })).toStrictEqual([
    { role: 'copies', target: { type: 'garden.bed', id: 'a1' } },
  ]);
});
