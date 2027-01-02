import { toSentenceStart } from '@heynixie/agent';
import { match } from 'ts-pattern';
import type { AccountRefusal } from './account-refusal.ts';

const PERMISSION_WORDS = {
  gmail: 'Gmail',
  calendar: 'calendar events',
  'calendar-list': 'the list of calendars',
  drive: 'Drive',
} as const;

// What the assistant hears when a call did nothing.
export function describeAccountRefusal(refusal: AccountRefusal, ownerName: string): string {
  const owner = toSentenceStart(ownerName);
  const page = 'on the Google page, at /google';

  return match(refusal)
    .with(
      { kind: 'no-account' },
      () =>
        `No Google account is connected that this work may use. ${owner} can connect one ${page}.`,
    )
    .with(
      { kind: 'choose-account' },
      () => 'Several Google accounts fit. Call again with the accountID of one of them.',
    )
    .with(
      { kind: 'account-off' },
      () =>
        `This Google account is turned off. ${owner} can turn it on from the Google page, at /google.`,
    )
    .with(
      { kind: 'sign-in-again' },
      () => `Google ended the sign-in of this account. ${owner} can sign in again ${page}.`,
    )
    .with(
      { kind: 'not-granted', why: 'left-out' },
      (refused) =>
        `${owner} gave nixie no access to ${PERMISSION_WORDS[refused.permission]} of this Google account. Signing in again ${page}, gives it.`,
    )
    .with(
      { kind: 'not-granted' },
      (refused) =>
        `The API for ${PERMISSION_WORDS[refused.permission]} is off in ${ownerName}'s Google project. ${owner} can turn it on in Google's console, and nixie sees it within a day.`,
    )
    .with(
      { kind: 'unknown-item' },
      () => 'nixie no longer has this item. Search for it again, then use the new ID.',
    )
    .with(
      { kind: 'mixed-accounts' },
      () => 'These items belong to two Google accounts. Make one call for each account.',
    )
    .with({ kind: 'no-part' }, () => 'The text has no such part. parts says how many it has.')
    .with({ kind: 'no-conversation' }, () => 'A mail can only be read from a thread.')
    .exhaustive();
}
