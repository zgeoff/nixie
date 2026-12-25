import type { Refusal, V1Source } from '@heynixie/v1-import/extension';
import { toLockCopy } from '@heynixie/vault/import';
import { z } from 'zod';
import { readV1VaultRows } from './read-v1-vault-rows.ts';
import type { V1CopyRow, V1Entry, V1EntryRow, V1Value, V1Vault, V1VaultRows } from './types.ts';

type VaultRead =
  | { readonly kind: 'read'; readonly vault: V1Vault }
  | { readonly kind: 'refused'; readonly refusals: readonly Refusal[] };

// v1's vault, or every reason that it can't come over. A refusal names an entry by its label, and
// never holds what the entry keeps.
export async function readV1Vault(source: V1Source): Promise<VaultRead> {
  const rows = readRows(source);

  if (typeof rows === 'string') {
    return {
      kind: 'refused',
      refusals: [buildDamage(`the v1 vault can't be read: ${rows}`)],
    };
  }

  const live = rows.entries.filter((row) => row.state !== 'forgotten');

  const read = await Promise.all(live.map((row) => readEntry(source, row)));

  const entries = read.flatMap((entry) => (entry.kind === 'read' ? [entry.entry] : []));
  const refusals = read.flatMap((entry) => (entry.kind === 'refused' ? [entry.refusal] : []));

  if (refusals.length > 0) {
    return { kind: 'refused', refusals };
  }

  const locks = await readLock(source, rows);

  return locks === null
    ? {
        kind: 'refused',
        refusals: [buildDamage("keys.db doesn't hold a copy of the key of your locked passwords")],
      }
    : { kind: 'read', vault: { rows, entries, ...locks } };
}

// The rows, or what is wrong with them.
function readRows(source: V1Source): V1VaultRows | string {
  try {
    return readV1VaultRows(source);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const [issue] = error.issues;

      return `${issue?.path.at(-1)?.toString() ?? 'a column'} holds a value that v1 never writes`;
    }

    if (error instanceof SyntaxError || (error instanceof Error && error.name === 'SQLiteError')) {
      return error.message;
    }

    throw error;
  }
}

function buildDamage(what: string): Refusal {
  return {
    code: 'source-damaged',
    detail: `${what}. Restore the v1 data from a backup taken by v1, and import again.`,
  };
}

type EntryRead =
  | { readonly kind: 'read'; readonly entry: V1Entry }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

async function readEntry(source: V1Source, row: V1EntryRow): Promise<EntryRead> {
  const label = await readKept(source, row.labelKeyID, 'label');

  if (label === null) {
    return {
      kind: 'refused',
      refusal: buildDamage(`keys.db doesn't hold the label of the vault entry ${row.account}`),
    };
  }

  // v1 seals a whole card as one value, and nixie keeps its number, its expiry and its code apart.
  if (row.isLocked && row.kind === 'card') {
    return {
      kind: 'refused',
      refusal: {
        code: 'vault-card-locked',
        detail: `The card “${label}” is locked, and a locked card can't come over. Unlock it in v1 first, import again, then lock it in nixie.`,
      },
    };
  }

  const value = await (row.isLocked ? readLocked(source, row) : readOpen(source, row));

  return value === null
    ? {
        kind: 'refused',
        refusal: buildDamage(`keys.db doesn't hold what “${label}” keeps in the vault`),
      }
    : { kind: 'read', entry: { row, label, value } };
}

// A value that v1 kept in keys.db, or null when it is gone or doesn't open.
async function readKept(source: V1Source, keyID: string, column: string): Promise<string | null> {
  const opened = await source.openKept(keyID, column);

  // A leading byte-order mark is part of a password.
  return opened.kind === 'open'
    ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(opened.bytes)
    : null;
}

async function readLocked(source: V1Source, row: V1EntryRow): Promise<V1Value | null> {
  // Only a passkey of v1's opens an entry that v1 locked for each passkey apart.
  if (row.entryKeyID === null) {
    return { kind: 'locked', key: null, value: '', boundTo: row.entryID };
  }

  const value = await readKept(source, row.secretKeyID, 'locked_secret');
  const key = await readKept(source, row.entryKeyID, 'entry_key');

  return value === null || key === null
    ? null
    : { kind: 'locked', key, value, boundTo: row.entryID };
}

const cardSchema = z
  .string()
  .transform((value, ctx): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'no JSON' });

      return z.NEVER;
    }
  })
  .pipe(
    z.object({ number: z.string().min(1), expiry: z.string().min(1), code: z.string().min(1) }),
  );

async function readOpen(source: V1Source, row: V1EntryRow): Promise<V1Value | null> {
  const secret = await readKept(source, row.secretKeyID, 'secret');

  if (secret === null || secret === '') {
    return null;
  }

  if (row.kind === 'password') {
    return { kind: 'password', password: secret };
  }

  const card = cardSchema.safeParse(secret);

  return card.success ? { kind: 'card', ...card.data } : null;
}

type LockRead = Pick<V1Vault, 'copies' | 'lock'>;

const NO_LOCK: LockRead = { lock: null, copies: [] };

// The pair that the locked entries need, or null when keys.db lost a part of it.
async function readLock(source: V1Source, rows: V1VaultRows): Promise<LockRead | null> {
  const isNeeded = rows.entries.some((row) => row.isLocked && row.state !== 'forgotten');
  const lock = rows.lock;

  if (!isNeeded || lock === null || lock.publicKey === null) {
    return NO_LOCK;
  }

  const recoveryCopy =
    lock.recoveryKeyID === null
      ? null
      : await readKept(source, lock.recoveryKeyID, 'recovery_copy');

  const copies = await Promise.all(
    listLiveCopies(rows.copies).map(async (row) => {
      const text = await readKept(source, row.keyID, 'lock_copy');

      const copy = text === null ? null : toLockCopy(text);

      return copy === null ? null : { passkeyID: row.passkeyID, copy };
    }),
  );

  // one that is gone or broken stays out, because the recovery code still opens the lock
  const kept = copies.filter((copy) => copy !== null);

  return lock.recoveryKeyID !== null && recoveryCopy === null
    ? null
    : {
        lock: {
          publicKey: Buffer.from(lock.publicKey).toString('base64url'),
          salt: Buffer.from(lock.salt).toString('base64url'),
          recoveryCopy,
        },
        copies: kept,
      };
}

interface LiveCopy {
  readonly passkeyID: string;
  readonly keyID: string;
}

function listLiveCopies(copies: readonly V1CopyRow[]): readonly LiveCopy[] {
  return copies.flatMap((row) =>
    row.isLive && row.passkeyID !== null ? [{ passkeyID: row.passkeyID, keyID: row.keyID }] : [],
  );
}
