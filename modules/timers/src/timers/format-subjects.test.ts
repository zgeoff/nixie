import { expect, test } from 'bun:test';
import { formatSubjects } from './format-subjects.ts';
import { parseSubjects } from './parse-subjects.ts';

test('it keeps each subject the timer serves, and no other reference', () => {
  const kept = formatSubjects([
    { role: 'copies', target: { type: 'garden.bed', id: 'b1' } },
    { role: 'cause', target: { type: 'garden.season', id: 's1' } },
    { role: 'serves', target: { type: 'garden.bed', id: 'b2' } },
  ]);

  expect(parseSubjects(kept)).toStrictEqual([
    { type: 'garden.bed', id: 'b1' },
    { type: 'garden.bed', id: 'b2' },
  ]);
});
