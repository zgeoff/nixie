import { toPlainBase64url } from '@heynixie/secrets';
import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ImportedEntry, VaultImport } from '@heynixie/vault/import';
import { match } from 'ts-pattern';

// One value of an entry, with the sealed key of a locked one.
interface KeptValue {
  readonly value: string;
  readonly key: string | null;
}

export interface KeptEntry {
  readonly shortID: string | null;
  readonly kind: string;
  readonly groupID: string;
  readonly isAssistantOwned: boolean;

  // null for a forgotten entry
  readonly live: {
    readonly label: string;
    readonly username: string | null;
    readonly sites: readonly string[];
    readonly isPending: boolean;
    readonly version: number;
    readonly values: readonly KeptValue[];
  } | null;
}

export interface KeptGroup {
  readonly shortID: string | null;
  readonly name: string;
  readonly isDefault: boolean;
}

interface KeptLock {
  readonly publicKey: string | null;
  readonly salt: string | null;
  readonly recoveryCopy: string | null;

  // by passkey ID
  readonly copies: ReadonlyMap<string, string>;
}

export interface KeptVault {
  readonly groups: ReadonlyMap<string, KeptGroup>;
  readonly entries: ReadonlyMap<string, KeptEntry>;
  readonly lock: KeptLock;
}

// One mismatch for each entry, group and lock of the staged store that differs from v1's. It names an
// entry by its ID alone, and never holds what an entry keeps.
export function collectVaultMismatches(given: VaultImport, staged: KeptVault): Mismatch[] {
  const expected = toKeptVault(given);

  return [
    ...collectDiffering('group', expected.groups, staged.groups),
    ...collectDiffering('entry', expected.entries, staged.entries),
    ...(Bun.deepEquals(expected.lock, staged.lock, true)
      ? []
      : [{ what: 'the lock of the vault', detail: 'the new store differs from what v1 gives' }]),
  ];
}

function toKeptVault(given: VaultImport): KeptVault {
  const lock = given.lock;

  return {
    groups: new Map(
      given.groups.map((group) => [
        group.groupID,
        { shortID: group.shortID, name: group.name, isDefault: group.isDefault },
      ]),
    ),
    entries: new Map(
      [
        ...given.forgotten.map((entry) => ({ entry, kind: entry.kind, live: null })),
        ...given.entries.map((entry) => ({
          entry,
          kind: entry.value.kind === 'locked' ? entry.value.holds : entry.value.kind,
          live: {
            label: entry.label,
            username: entry.username,
            sites: entry.sites,
            isPending: entry.pending !== null,
            version: entry.version,
            values: toKeptValues(entry),
          },
        })),
      ].map((kept) => [
        kept.entry.entryID,
        {
          shortID: kept.entry.shortID,
          kind: kept.kind,
          groupID: kept.entry.groupID,
          isAssistantOwned: kept.entry.isAssistantOwned,
          live: kept.live,
        },
      ]),
    ),
    lock:
      lock === null
        ? { publicKey: null, salt: null, recoveryCopy: null, copies: new Map() }
        : {
            publicKey: toPlainBase64url(lock.publicKey),
            salt: toPlainBase64url(lock.salt),
            recoveryCopy: toPlainBase64url(lock.recoveryCopy ?? ''),
            copies: new Map(
              given.copies.map((copy) => [copy.passkeyID, toPlainBase64url(copy.copy) ?? '']),
            ),
          },
  };
}

function toKeptValues(entry: ImportedEntry): readonly KeptValue[] {
  return match(entry.value)
    .with({ kind: 'password' }, (value) => [{ value: value.password, key: null }])
    .with({ kind: 'locked' }, (value) => [
      { value: toPlainBase64url(value.value) ?? '', key: toPlainBase64url(value.key ?? '') },
    ])
    .with({ kind: 'card' }, (card) => [
      {
        value: JSON.stringify({ number: card.number, expiry: card.expiry, code: card.code }),
        key: null,
      },
    ])
    .exhaustive();
}

function collectDiffering<T>(
  what: string,
  expected: ReadonlyMap<string, T>,
  staged: ReadonlyMap<string, T>,
): Mismatch[] {
  const differing = [...expected].filter(([id, one]) => !Bun.deepEquals(one, staged.get(id), true));
  const unknown = [...staged].filter(([id]) => !expected.has(id));

  return [
    ...differing.map(([id]) => ({
      what: `vault ${what} ${id}`,
      detail: 'the new store differs from what v1 gives',
    })),
    ...unknown.map(([id]) => ({
      what: `vault ${what} ${id}`,
      detail: `the new store holds it, and v1 has no such ${what}`,
    })),
  ];
}
