import { expect, test } from 'bun:test';
import { OWN_ACCOUNT } from './own-account.ts';

test('it leaves a command as it is', () => {
  expect(OWN_ACCOUNT.wrap(['bash', '-c', 'ls'])).toStrictEqual(['bash', '-c', 'ls']);
});
