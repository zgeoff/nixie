import { expect, test } from 'bun:test';
import { parseEnrolInput } from './parse-enrol-input.ts';

test('it reads an enrolment with its three fields', () => {
  const input = { clientActionID: 'act-1', code: 'abcde-fghjk', deviceName: 'Kitchen tablet' };

  expect(parseEnrolInput(input)).toStrictEqual({ kind: 'valid', input });
});

test.each([
  [
    'a blank device name',
    { clientActionID: 'act-1', code: 'abcde', deviceName: '  ' },
    'set deviceName to a name of 1 to 100 characters',
  ],
  [
    'a device name over 100 characters',
    { clientActionID: 'act-1', code: 'abcde', deviceName: 'x'.repeat(101) },
    'set deviceName to a name of 1 to 100 characters',
  ],
  [
    'another field',
    { clientActionID: 'act-1', code: 'abcde', deviceName: 'Tablet', scope: 'full' },
    'remove scope; send only clientActionID, code, deviceName',
  ],
  ['no object', 'abcde', 'send an object with clientActionID, code, deviceName'],
])('it refuses an enrolment with %s', (_name, input, issue) => {
  expect(parseEnrolInput(input)).toStrictEqual({ kind: 'invalid', issue });
});
