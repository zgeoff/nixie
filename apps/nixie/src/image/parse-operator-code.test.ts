import { expect, test } from 'bun:test';
import { parseOperatorCode } from './parse-operator-code.ts';

test('it returns the code in the line that nixie enrol-code prints', () => {
  expect(
    parseOperatorCode('enrolment code K7Q2M-X9P4R, works once until 2026-03-04T10:15:00.000Z\n'),
  ).toBe('K7Q2M-X9P4R');
});

test('it throws what the command printed when that holds no code', () => {
  expect(() =>
    parseOperatorCode('refused not-running: no nixie answers at /data/nixie.db.host.sock\n'),
  ).toThrow(/refused not-running/u);
});
