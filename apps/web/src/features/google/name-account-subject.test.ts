import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameAccountSubject } from './name-account-subject.ts';
import { buildMockGoogleAccount } from './test-utils/build-mock-google-account.ts';

test.each([
  ['account-1', 'the Google account sam@garden.example'],
  ['account-gone', null],
])('it names the account %s as %p', async (id, expected) => {
  const stub = buildStubNixie({
    'google.list-accounts': { accounts: [buildMockGoogleAccount()], forgotten: [] },
  });

  const named = await nameAccountSubject({ type: 'google.account', id }, (name, input) =>
    runRead(stub.nixie, name, input),
  );

  expect(named).toBe(expected);
});
