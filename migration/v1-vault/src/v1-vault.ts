import { SecretRefusedError } from '@heynixie/secrets';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildLockRecords, importVault } from '@heynixie/vault/import';
import { buildHistoryCopies } from './build-history-copies.ts';
import { collectVaultMismatches } from './collect-vault-mismatches.ts';
import { readStagedVault } from './read-staged-vault.ts';
import { readV1Vault } from './read-v1-vault.ts';
import { toVaultImport } from './to-vault-import.ts';
import type { V1Vault } from './types.ts';

// Imports v1's passwords, cards and groups, with the locks that your passkeys and your recovery code
// open. A locked password comes over closed, so the import never sees it.
export function v1Vault(): FeatureImporter {
  return {
    name: 'vault',
    tables: [
      'locked_wrappers',
      'vault_entries',
      'vault_groups',
      'vault_key_marks',
      'vault_lock',
      'vault_lock_copies',
    ],
    check: (source) => readRefusals(source),
    historyReferences: (source) => Promise.resolve(buildHistoryCopies(source)),
    run: (source, target) => writeVaultImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

async function readRefusals(source: V1Source): Promise<readonly Refusal[]> {
  const read = await readV1Vault(source);

  return read.kind === 'refused' ? read.refusals : collectLockRefusals(read.vault);
}

// The vault says which locked entry nothing could ever open here.
function collectLockRefusals(vault: V1Vault): readonly Refusal[] {
  return vault.entries.flatMap((entry) => {
    if (entry.value.kind !== 'locked') {
      return [];
    }

    try {
      buildLockRecords({
        lock: vault.lock,
        copies: vault.copies,
        keys: [{ label: entry.label, key: entry.value.key }],
        actorID: 'v1',
        atMs: 0,
        newID: () => crypto.randomUUID(),
      });

      return [];
    } catch (error) {
      if (error instanceof SecretRefusedError) {
        return [{ code: 'vault-entry-locked', detail: error.message }];
      }

      throw error;
    }
  });
}

async function writeVaultImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const vault = await readCheckedVault(source);

  const given = toImport(vault, source, target);

  await target.write((tx, log) => importVault(tx, log, given));

  return buildReport(vault);
}

async function readCheckedVault(source: V1Source): Promise<V1Vault> {
  const read = await readV1Vault(source);

  if (read.kind === 'refused') {
    throw new Error(`the v1 vault changed after its check: ${read.refusals[0]?.detail ?? ''}`);
  }

  return read.vault;
}

function toImport(vault: V1Vault, source: V1Source, target: StagedStore) {
  return toVaultImport(vault, {
    actors: target.actors,
    eventIDOf: target.eventIDOf,
    headAtMs: source.head.recordedAtMs,
    newID: () => crypto.randomUUID(),
  });
}

const NOTHING_LOCKED = 'nothing in the vault is locked, so nixie makes a new key at the first lock';

function buildReport(vault: V1Vault): ImportReport {
  const rows = vault.rows;
  const lockRows = rows.lock === null ? 0 : 1;
  const keptLocks = vault.lock === null ? 0 : lockRows;
  const lockedCount = vault.entries.filter((entry) => entry.value.kind === 'locked').length;

  const excluded = [
    { table: 'vault_lock', rows: lockRows - keptLocks, reason: NOTHING_LOCKED },
    ...collectLeftCopies(vault),
    {
      table: 'locked_wrappers',
      rows: rows.wrapperCount,
      reason: 'no locked entry uses it',
    },
  ];

  return {
    counts: {
      'vault.groups': rows.groups.length,
      'vault.entries': vault.entries.length,
      'vault.locked': lockedCount,
      'vault.forgotten': rows.entries.length - vault.entries.length,
    },
    accounted: {
      vault_entries: buildAccount(rows.entries.length, 0),
      vault_groups: buildAccount(rows.groups.length, 0),
      vault_lock: buildAccount(keptLocks, lockRows - keptLocks),
      vault_lock_copies: buildAccount(
        vault.copies.length,
        rows.copies.length - vault.copies.length,
      ),
      locked_wrappers: buildAccount(0, rows.wrapperCount),
      vault_key_marks: {
        kind: 'derived',
        reason: 'keys that v1 was about to remove; none belongs to an entry',
      },
    },
    excluded: excluded.filter((one) => one.rows > 0),
    ...(rows.pageCount === 0
      ? {}
      : {
          unseen: [
            {
              what: 'pages where a sign-in failed',
              detail: `${String(rows.pageCount)} pages that v1 kept of a failed sign-in stay in its folder, under debug/fill`,
            },
          ],
        }),
  };
}

// The passkeys' copies that stay behind, by why.
function collectLeftCopies(vault: V1Vault): ImportReport['excluded'] {
  const all = vault.rows.copies.length;
  const table = 'vault_lock_copies';

  if (vault.lock === null) {
    return [{ table, rows: all, reason: NOTHING_LOCKED }];
  }

  const live = vault.rows.copies.filter((row) => row.isLive && row.passkeyID !== null).length;

  return [
    { table, rows: all - live, reason: 'the passkey was removed, so its copy opens nothing' },
    {
      table,
      rows: live - vault.copies.length,
      reason:
        "the copy can't be read, so open the lock with your recovery code to give that passkey a new one",
    },
  ];
}

function buildAccount(imported: number, skipped: number): TableAccount {
  return { kind: 'rows', imported, skipped, pending: 0, unrepresentable: 0 };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const vault = await readCheckedVault(source);
  const staged = await readStagedVault(target);

  return collectVaultMismatches(toImport(vault, source, target), staged);
}
