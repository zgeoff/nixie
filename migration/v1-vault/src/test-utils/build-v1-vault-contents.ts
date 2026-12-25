import type { V1TestSourceContents } from '@heynixie/v1-import/test-utils';
import { buildV1Record } from '@heynixie/v1-import/test-utils';

const TABLES = [
  `create table vault_groups (
    group_id text primary key, short_id text not null unique, name text not null unique,
    is_default integer not null, updated_sequence integer not null) strict`,
  `create table vault_entries (
    entry_id text primary key, account text not null unique, kind text not null,
    group_id text not null, is_locked integer not null, is_assistant_owned integer not null,
    origins text not null, place_id text, username text, label_key_id text not null,
    secret_key_id text not null, version integer not null, state text not null,
    removal_counter integer not null, updated_sequence integer not null, created_at integer,
    is_noticed integer not null default 0, fingerprint text, entry_key_id text) strict`,
  'create table vault_key_marks (key_id text primary key, marked_at integer not null) strict',
  `create table locked_wrappers (
    entry_id text not null, credential_id text not null, key_id text not null unique,
    salt text not null, primary key (entry_id, credential_id)) strict`,
  `create table vault_lock (
    id integer primary key check (id = 1), salt blob not null, public_key blob,
    recovery_key_id text) strict`,
  `create table vault_lock_copies (
    credential_id text primary key, key_id text not null unique) strict`,
];

interface FixtureEntry {
  readonly entryID: string;
  readonly account: string;
  readonly label: string;

  // What v1 packed: the password, the card as JSON, or the sealed text of a locked entry.
  readonly secret: string;
  readonly kind?: 'card' | 'password';
  readonly username?: string | null;
  readonly sites?: readonly string[];
  readonly isAssistantOwned?: boolean;
  readonly version?: number;
  readonly state?: 'forgotten' | 'pending' | 'ready';
  readonly isNoticed?: boolean;

  // The entry's key, sealed to the lock, or null for an entry that v1 locked for each passkey apart.
  readonly lockedWith?: string | null;
}

export interface V1VaultFixture {
  readonly entries: readonly FixtureEntry[];
  readonly lock?: {
    readonly publicKey: string;
    readonly salt: string;
    readonly recoveryCopy: string | null;
  };

  // By the credential ID of the passkey.
  readonly copies?: readonly { readonly credentialID: string; readonly copy: string }[];

  // The first sequence that the records take, and the time of each one.
  readonly fromSequence: number;
  readonly atMs: number;

  // Accounts whose page a fill failed on, with the page kept.
  readonly failedFills?: readonly string[];
}

export interface V1VaultContents extends V1TestSourceContents {
  readonly kept: ReadonlyMap<string, { readonly column: string; readonly value: string }>;
}

const GROUP_ID = 'aaaaaaaa-0000-4000-8000-0000000000d1';

// The records, the tables and the kept values of a v1 vault with one group, which is the default.
export function buildV1VaultContents(fixture: V1VaultFixture): V1VaultContents {
  const kept = new Map<string, { column: string; value: string }>();

  const keep = (keyID: string, column: string, value: string): string => {
    kept.set(keyID, { column, value });

    return keyID;
  };

  const rows = [
    `insert into vault_groups values ('${GROUP_ID}', 'g7k2m9x4qd', 'garden', 1, 1)`,
    ...fixture.entries.map((entry, index) => buildEntryRow(entry, index, fixture.atMs)),
  ];

  for (const entry of fixture.entries.filter((one) => one.state !== 'forgotten')) {
    keep(`${entry.entryID}-label`, 'label', entry.label);

    const column = entry.lockedWith === undefined ? 'secret' : 'locked_secret';

    keep(`${entry.entryID}-secret`, column, entry.secret);

    if (typeof entry.lockedWith === 'string') {
      keep(`${entry.entryID}-key`, 'entry_key', entry.lockedWith);
    }
  }

  if (fixture.lock !== undefined) {
    const recovery = fixture.lock.recoveryCopy;

    const recoveryID =
      recovery === null ? 'null' : `'${keep('vault-recovery', 'recovery_copy', recovery)}'`;

    rows.push(
      `insert into vault_lock values (1, ${toBlob(fixture.lock.salt)}, ${toBlob(fixture.lock.publicKey)}, ${recoveryID})`,
    );
  }

  for (const [index, copy] of (fixture.copies ?? []).entries()) {
    const keyID = keep(`vault-copy-${String(index)}`, 'lock_copy', copy.copy);

    rows.push(`insert into vault_lock_copies values ('${copy.credentialID}', '${keyID}')`);
  }

  return { records: buildRecords(fixture), extraSQL: [...TABLES, ...rows], kept };
}

function buildEntryRow(entry: FixtureEntry, index: number, atMs: number): string {
  const username = entry.username ?? null;
  const sites = entry.sites ?? (entry.kind === 'card' ? [] : ['https://shop.test']);

  const values = [
    toText(entry.entryID),
    toText(entry.account),
    toText(entry.kind ?? 'password'),
    toText(GROUP_ID),
    entry.lockedWith === undefined ? 0 : 1,
    entry.isAssistantOwned === true ? 1 : 0,
    toText(JSON.stringify(sites)),
    'null',
    username === null ? 'null' : toText(username),
    toText(`${entry.entryID}-label`),
    toText(`${entry.entryID}-secret`),
    entry.version ?? 1,
    toText(entry.state ?? 'ready'),
    0,
    index + 10,
    atMs,
    entry.isNoticed === true ? 1 : 0,
    'null',
    typeof entry.lockedWith === 'string' ? toText(`${entry.entryID}-key`) : 'null',
  ];

  return `insert into vault_entries values (${values.join(', ')})`;
}

function toText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function toBlob(base64url: string): string {
  return `x'${Buffer.from(base64url, 'base64url').toString('hex')}'`;
}

function buildRecords(fixture: V1VaultFixture) {
  const drafts = [
    {
      kind: 'vault.group_added',
      payload: { groupID: GROUP_ID, shortID: 'g7k2m9x4qd', name: 'garden' },
    },
    ...fixture.entries.map((entry) => ({
      kind: 'vault.entry_added',
      payload: {
        entryID: entry.entryID,
        account: entry.account,
        username: entry.username ?? null,
        state: entry.state === 'pending' ? 'pending' : 'ready',
      },
    })),
    ...(fixture.failedFills ?? []).map((account) => ({
      kind: 'account.fill_failed',
      payload: { account, hasDump: true },
    })),
  ];

  return drafts.map((draft, index) =>
    buildV1Record({
      sequence: fixture.fromSequence + index,
      recordedAtMs: fixture.atMs,
      kind: draft.kind,
      thread: null,
      payload: JSON.stringify(draft.payload),
    }),
  );
}
