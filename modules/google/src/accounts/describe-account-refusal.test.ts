import { expect, test } from 'bun:test';
import { accountRefusal } from './account-refusal.ts';
import { describeAccountRefusal } from './describe-account-refusal.ts';

test.each([
  [
    { kind: 'no-account' },
    'No Google account is connected that this work may use. Wren can connect one on the Google page, at /google.',
  ],
  [
    { kind: 'choose-account', accounts: [] },
    'Several Google accounts fit. Call again with the accountID of one of them.',
  ],
  [
    { kind: 'account-off', accountID: 'acc-1' },
    'This Google account is turned off. Wren can turn it on from the Google page, at /google.',
  ],
  [
    { kind: 'sign-in-again', accountID: 'acc-1' },
    'Google ended the sign-in of this account. Wren can sign in again on the Google page, at /google.',
  ],
  [
    { kind: 'not-granted', accountID: 'acc-1', permission: 'gmail', why: 'left-out' },
    'Wren gave nixie no access to Gmail of this Google account. Signing in again on the Google page, at /google, gives it.',
  ],
  [
    { kind: 'not-granted', accountID: 'acc-1', permission: 'drive', why: 'api-off' },
    "The API for Drive is off in Wren's Google project. Wren can turn it on in Google's console, and nixie sees it within a day.",
  ],
  [
    { kind: 'unknown-item' },
    'nixie no longer has this item. Search for it again, then use the new ID.',
  ],
  [
    { kind: 'mixed-accounts' },
    'These items belong to two Google accounts. Make one call for each account.',
  ],
])('it describes %j', (refusal, expected) => {
  const words = describeAccountRefusal(accountRefusal.parse(refusal), 'Wren');

  expect(words).toBe(expected);
});
