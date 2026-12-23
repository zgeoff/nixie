import { expect, test } from 'bun:test';
import { parseStoredRuling } from './parse-stored-ruling.ts';

test('it reads what a ruling keeps', () => {
  const payload = { text: 'a rule', credits: [], contacts: 'any' as const };
  const ruling = parseStoredRuling({ kind: 'present', payload });

  expect(ruling).toStrictEqual(payload);
});

test('it gives null for a ruling with no reason', () => {
  expect(parseStoredRuling({ kind: 'present', payload: { contacts: 'any' } })).toBeNull();
});
