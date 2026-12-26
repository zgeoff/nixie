import { expect, test } from 'bun:test';
import { parseEnrolmentCode } from './parse-enrolment-code.ts';

test('it reads the code from the line that enrol-code prints', () => {
  const printed = 'enrolment code KQ7PX-2M4RD, works once until 2026-03-04T10:15:00.000Z\n';

  expect(parseEnrolmentCode(printed)).toBe('KQ7PX-2M4RD');
});

test('it returns null when no line holds a code', () => {
  expect(parseEnrolmentCode('nixie is not running\n')).toBeNull();
});
