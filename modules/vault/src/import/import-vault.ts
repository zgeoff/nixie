import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { secrets } from '@heynixie/secrets';
import type { KeptImport } from '@heynixie/secrets';
import type { WriteTransaction } from '@heynixie/storage';
import { match } from 'ts-pattern';
import { VAULT_FEATURE_NAME } from '../constants.ts';
import { buildCardValues } from '../entry/build-card-values.ts';
import { buildPasswordSites } from '../entry/build-password-sites.ts';
import { buildVaultRecords } from './build-vault-records.ts';
import { importLocks } from './import-locks.ts';
import type { ImportedEntry, VaultImport } from './types.ts';

// Keeps the vault of an earlier nixie in a new installation, or nothing of it. Only the import calls
// it. The locks come first, because a locked secret names its key, and an entry names its secrets.
export async function importVault(
  tx: WriteTransaction,
  log: EventLog,
  given: VaultImport,
): Promise<void> {
  const act = { actorID: given.actorID, atMs: given.atMs, newID: given.newID };

  const locked = given.entries.flatMap((entry) =>
    entry.value.kind === 'locked'
      ? [{ entryID: entry.entryID, label: entry.label, key: entry.value.key }]
      : [],
  );

  const locks = await importLocks(tx, log, {
    ...act,
    lock: given.lock,
    copies: given.copies,
    keys: locked.map((entry) => ({ label: entry.label, key: entry.key })),
  });

  const keyIDs = new Map(
    locked.map((entry, index) => [entry.entryID, locks.keyIDs[index] ?? ''] as const),
  );

  const kept = given.entries.map((entry) =>
    buildEntrySecrets(entry, keyIDs.get(entry.entryID) ?? ''),
  );

  const stored = await secrets.importKept(tx, log, { ...act, kept: kept.flat() });

  // The refs come back in one list, in the order of the entries.
  let taken = 0;

  const refs = kept.map((own) => {
    const first = taken;

    taken += own.length;

    return stored.refs.slice(first, taken);
  });

  const records = buildVaultRecords(given, refs);

  const result = await importEvents(tx, log, records);

  if (result.kind === 'refused') {
    throw new Error(`no entry of the vault was brought in: ${result.detail}`);
  }
}

function buildEntrySecrets(entry: ImportedEntry, keyID: string): KeptImport['kept'] {
  const home = {
    feature: VAULT_FEATURE_NAME,
    type: 'entry',
    label: entry.label,
    shortID: entry.shortID,
  };

  return match(entry.value)
    .returnType<KeptImport['kept']>()
    .with({ kind: 'password' }, (value) => [
      { ...home, value: value.password, sites: buildPasswordSites(entry.sites) },
    ])
    .with({ kind: 'locked' }, (value) => [
      {
        ...home,
        sealed: { keyID, value: value.value, boundTo: value.boundTo },
        sites: buildPasswordSites(entry.sites),
      },
    ])
    .with({ kind: 'card' }, (value) =>
      buildCardValues(value).map((part) => Object.assign(part, home)),
    )
    .exhaustive();
}
