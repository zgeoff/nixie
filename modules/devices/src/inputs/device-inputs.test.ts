import { expect, test } from 'bun:test';
import { deviceInputs } from './device-inputs.ts';

test('it reads an enrolment with its three fields', () => {
  const input = { clientActionID: 'act-1', code: 'abcde-fghjk', deviceName: 'Kitchen tablet' };

  expect(deviceInputs.enrol.safeParse(input)).toMatchObject({ success: true, data: input });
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
  expect(
    deviceInputs.enrol.safeParse(input).error?.issues.map((found) => found.message),
  ).toStrictEqual([issue]);
});

test('it refuses a revoke with no session ID', () => {
  const parsed = deviceInputs.revoke.safeParse({});

  expect(parsed.error?.issues.map((found) => found.message)).toStrictEqual([
    'set sessionID to a session that devices.list returned',
  ]);
});

test.each([
  { name: 'an empty object', input: {}, success: true },
  { name: 'an object with a field', input: { all: true }, success: false },
  { name: 'null', input: null, success: false },
])('it reads $name as success $success for an operation with no input', (row) => {
  expect(deviceInputs.none.safeParse(row.input).success).toBe(row.success);
});

test('it refuses a code for a kind that no code signs in, and names those that one does', () => {
  const parsed = deviceInputs
    .issueOperatorCode({ byCode: ['app', 'screen'] })
    .safeParse({ sessionKind: 'reader' });

  expect(parsed.error?.issues.map((found) => found.message)).toStrictEqual([
    'set sessionKind to one of app, screen',
  ]);
});
