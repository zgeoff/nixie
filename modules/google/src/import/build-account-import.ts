import type { ImportRecord } from '@heynixie/events/import';
import type { JsonObject } from '@heynixie/kernel';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import { toAccountAddress } from '../state/to-account-address.ts';

export interface AccountImport {
  readonly accountID: string;
  readonly shortID: string;
  readonly actorID: string;

  // As Google gave it.
  readonly email: string;

  // What keeps its sign-in, and the feature's own fingerprint of Google's ID of the account.
  readonly signInRef: string;
  readonly identityDigest: string;

  // As Google names them: what you granted.
  readonly scopes: readonly string[];
  readonly signedInAtMs: number;
  readonly endsAtMs: number | null;

  // When you turned it off, or null for one that is on.
  readonly offAtMs: number | null;

  // Since when only a new sign-in helps, and when it last worked.
  readonly endedAtMs: number;
  readonly lastWorkedAtMs: number | null;
}

// The events of an account from an earlier nixie. It arrives ended, because a renewal needs the secret
// of your client, which you set later.
export function buildAccountImport(account: AccountImport, newID: () => string): ImportRecord[] {
  const buildRecord = (
    kind: string,
    atMs: number,
    clear: JsonObject,
    payload: JsonObject = {},
  ): ImportRecord => ({
    eventID: newID(),
    atMs,
    actorID: account.actorID,
    kind,
    subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
    clear,
    content: { kind: 'present', payload },
  });

  const signedIn = buildRecord(
    ACCOUNT_KINDS.signedIn,
    account.signedInAtMs,
    {
      signIn: newID(),
      signInRef: account.signInRef,
      identityDigest: account.identityDigest,
      actionID: null,
      scopes: [...account.scopes],
      endsAtMs: account.endsAtMs,
    },
    { address: toAccountAddress(account.email) },
  );

  const ended = buildRecord(ACCOUNT_KINDS.changed, account.endedAtMs, {
    now: 'ended',
    why: null,
    lastWorkedAtMs: account.lastWorkedAtMs,
  });

  const off =
    account.offAtMs === null
      ? []
      : [
          buildRecord(ACCOUNT_KINDS.changed, account.offAtMs, {
            now: 'off',
            why: null,
            lastWorkedAtMs: null,
          }),
        ];

  return [{ ...signedIn, shortID: account.shortID }, ended, ...off];
}
