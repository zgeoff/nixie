import { expect, test } from 'bun:test';
import { formatCopies } from './format-copies.ts';
import { parseCopies } from './parse-copies.ts';

test('it keeps each subject an event copies, and no other reference', () => {
  const kept = formatCopies([
    { role: 'copies', target: { type: 'garden.bed', id: 'b1' } },
    { role: 'cause', target: { type: 'garden.season', id: 's1' } },
    { role: 'copies', target: { type: 'garden.bed', id: 'b2' } },
  ]);

  expect(parseCopies(kept)).toStrictEqual([
    { type: 'garden.bed', id: 'b1' },
    { type: 'garden.bed', id: 'b2' },
  ]);
});
