import type { ImportRecord } from '@heynixie/events/import';
import { buildAccountImport } from '@heynixie/google/import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { GOOGLE_FEATURE } from './constants.ts';
import type { PlannedAccount } from './types.ts';

interface RecordIDs {
  readonly signInRef: string;
  readonly newID: () => string;
}

// The events that bring the account into the Google feature, which knows it again by Google's own ID.
export function buildAccountRecords(
  account: PlannedAccount,
  ids: RecordIDs,
  target: Pick<StagedStore, 'actors' | 'fingerprint'>,
): readonly ImportRecord[] {
  return buildAccountImport(
    {
      accountID: account.accountID,
      shortID: account.shortID,
      actorID: target.actors.ownerID,
      email: account.email,
      signInRef: ids.signInRef,
      identityDigest: target.fingerprint(GOOGLE_FEATURE, account.googleID),
      scopes: account.scopes,
      signedInAtMs: account.signedInAtMs,
      endsAtMs: account.endsAtMs,
      offAtMs: account.offAtMs,
      endedAtMs: account.endedAtMs,
      lastWorkedAtMs: account.lastWorkedAtMs,
    },
    ids.newID,
  );
}
