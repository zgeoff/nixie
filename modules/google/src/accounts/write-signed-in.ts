import type { WriteTx } from '@heynixie/kernel';
import type { SignedIn } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE, DAY_MS } from '../constants.ts';
import { readAccount } from '../state/read-account.ts';
import { toAccountAddress } from '../state/to-account-address.ts';
import type { GoogleScope, GoogleSignIns } from '../types.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { NewsDesk } from './types.ts';
import { writeWorksAgain } from './write-works-again.ts';

// How long before the end of a sign-in the news says so.
export const ENDING_MS = 3 * DAY_MS;

export interface SignedInParts {
  readonly signIns: Pick<GoogleSignIns, 'remove'>;
  readonly desk: NewsDesk;
}

// Keeps an account that you signed in to. One that nixie has already keeps its ID and stays off if you
// turned it off, also when you connected it as a new one. A throw keeps nothing, and the token ends.
export async function writeSignedIn(
  tx: WriteTx<GoogleScope>,
  signedIn: SignedIn,
  parts: SignedInParts,
): Promise<void> {
  const identity = signedIn.account;

  invariant(
    identity !== null && identity.email !== null && identity.email !== '',
    "Google named no account and address, so nixie can't keep the sign-in",
  );

  const begun = await tx.db
    .selectFrom('google_sign_ins')
    .select('action_id')
    .where('sign_in', '=', signedIn.signIn)
    .executeTakeFirst();

  invariant(begun !== undefined, 'nixie began every sign-in that finishes');

  const identityDigest = tx.fingerprint(identity.subject);

  const row = await tx.db
    .selectFrom('google_accounts')
    .select(['account_id', 'broken_since_ms'])
    .where('event_id', 'is not', null)
    .where('identity_digest', '=', identityDigest)
    .executeTakeFirst();

  const known = row === undefined ? null : await readAccount(tx, row.account_id);

  if (known !== null && known.signInRef !== signedIn.ref) {
    await parts.signIns.remove(tx, known.signInRef);
  }

  const subject =
    known === null
      ? tx.newSubject(ACCOUNT_SUBJECT_TYPE)
      : ({ type: ACCOUNT_SUBJECT_TYPE, id: known.accountID } as const);

  await tx.append({
    kind: ACCOUNT_KINDS.signedIn,
    subject,
    clear: {
      signIn: signedIn.signIn,
      signInRef: signedIn.ref,
      identityDigest,
      actionID: begun.action_id,
      scopes: [...signedIn.scopes],
      endsAtMs: signedIn.endsAtMs,
    },
    payload: { address: toAccountAddress(identity.email) },
    copies: [],
  });

  // Nothing told of an end that no worker noted yet, so nothing tells of the return either.
  if (known !== null && typeof row?.broken_since_ms === 'number') {
    await writeWorksAgain(tx, parts.desk, known);
  }

  if (known !== null && known.endsAtMs !== null) {
    await parts.desk.cancelTimer(tx, toTimerKey('ending', known.accountID, known.endsAtMs));
  }

  if (signedIn.endsAtMs !== null) {
    await parts.desk.setTimer(tx, {
      key: toTimerKey('ending', subject.id, signedIn.endsAtMs),
      dueAtMs: Math.max(tx.nowMs, signedIn.endsAtMs - ENDING_MS),
      accountID: subject.id,
    });
  }
}
