import { expect, test } from 'bun:test';
import { pickEnrolment } from './pick-enrolment.ts';

test('it gives the session and the token of a done sign-in', () => {
  const enrolment = pickEnrolment({
    kind: 'done',
    actionID: 'action-1',
    value: { kind: 'enrolled', sessionID: 'ses-1', token: 'tok-1' },
  });

  expect(enrolment).toStrictEqual({ kind: 'enrolled', sessionID: 'ses-1', token: 'tok-1' });
});

test('it reads a code that is no code as an invalid one', () => {
  const enrolment = pickEnrolment({
    kind: 'invalid',
    issues: [{ path: ['code'], message: 'set code to the enrolment code, as typed' }],
  });

  expect(enrolment).toStrictEqual({ kind: 'invalid-code' });
});

test('it keeps a stop apart from a refusal', () => {
  expect(pickEnrolment({ kind: 'stopped', hasBegun: false })).toStrictEqual({ kind: 'stopped' });
});

test('it throws for a sign-in that a policy asks about', () => {
  expect(() =>
    pickEnrolment({
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q-1',
    }),
  ).toThrow('devices.enrol ended asked');
});

test('it throws for an issue with anything but the code', () => {
  expect(() =>
    pickEnrolment({
      kind: 'invalid',
      issues: [{ path: ['deviceName'], message: 'set deviceName to a name' }],
    }),
  ).toThrow('devices.enrol refused what the contract let through');
});
