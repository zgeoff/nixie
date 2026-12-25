import { expect, test } from 'bun:test';
import { ServerFaultError } from '../server-fault-error.ts';
import { toReason } from './to-reason.ts';

test.each([
  [
    "nixie's own words",
    new ServerFaultError('the server refused the key'),
    'the server refused the key',
  ],
  [
    'nothing of an error from elsewhere',
    new Error('connect ECONNREFUSED 10.4.7.9'),
    "nixie couldn't reach the server",
  ],
])('it gives %s', (_name, error, reason) => {
  expect(toReason(error)).toBe(reason);
});
