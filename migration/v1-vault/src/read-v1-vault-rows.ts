import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1VaultRows } from './types.ts';

const text = z.string().min(1);
const whole = z.union([z.int(), z.bigint()]).transform(Number);
const flag = whole.pipe(z.union([z.literal(0), z.literal(1)])).transform((value) => value === 1);
const added = { added_sequence: whole.nullable(), added_at: whole.nullable() };

const groupRows = z.array(
  z.object({ ...added, group_id: text, short_id: text, name: text, is_default: flag }),
);

const entryRows = z.array(
  z.object({
    ...added,
    entry_id: text,
    account: text,
    kind: z.enum(['card', 'password']),
    group_id: text,
    is_locked: flag,
    is_assistant_owned: flag,
    origins: z.string().transform((value) => z.array(z.string()).parse(JSON.parse(value))),
    username: z.string().nullable(),
    label_key_id: text,
    secret_key_id: text,
    entry_key_id: text.nullable(),
    version: whole,
    state: z.enum(['forgotten', 'pending', 'ready']),
    created_at: whole.nullable(),
    is_noticed: flag,
    added_state: z.string().nullable(),
  }),
);

const lockRow = z
  .object({
    salt: z.instanceof(Uint8Array),
    public_key: z.instanceof(Uint8Array).nullable(),
    recovery_key_id: text.nullable(),
  })
  .nullish();

const copyRows = z.array(z.object({ key_id: text, passkey_id: text.nullable(), is_live: flag }));
const count = z.object({ count: whole });

// Every row of v1's vault, forgotten entries too. Throws for a value that its strict column can't
// hold, or that no entry can work without.
export function readV1VaultRows(source: V1Source): V1VaultRows {
  const groups = groupRows.parse(
    source.all(
      `SELECT group_id, short_id, name, is_default,
        (SELECT min(sequence) FROM records WHERE kind = 'vault.group_added'
          AND json_extract(payload, '$.groupID') = group_id) AS added_sequence,
        (SELECT min(recorded_at) FROM records WHERE kind = 'vault.group_added'
          AND json_extract(payload, '$.groupID') = group_id) AS added_at
      FROM vault_groups ORDER BY name`,
    ),
  );

  const entries = entryRows.parse(
    source.all(
      `SELECT entry_id, account, kind, group_id, is_locked, is_assistant_owned, origins, username,
        label_key_id, secret_key_id, entry_key_id, version, state, created_at, is_noticed,
        (SELECT min(sequence) FROM records WHERE kind = 'vault.entry_added'
          AND json_extract(payload, '$.entryID') = entry_id) AS added_sequence,
        (SELECT min(recorded_at) FROM records WHERE kind = 'vault.entry_added'
          AND json_extract(payload, '$.entryID') = entry_id) AS added_at,
        (SELECT json_extract(payload, '$.state') FROM records WHERE kind = 'vault.entry_added'
          AND json_extract(payload, '$.entryID') = entry_id ORDER BY sequence LIMIT 1) AS added_state
      FROM vault_entries ORDER BY updated_sequence, entry_id`,
    ),
  );

  const lock = lockRow.parse(
    source.get('SELECT salt, public_key, recovery_key_id FROM vault_lock WHERE id = 1'),
  );

  const copies = copyRows.parse(
    source.all(
      `SELECT key_id, passkey_id, passkey_id IS NOT NULL AND revoked_at IS NULL AS is_live
      FROM vault_lock_copies LEFT JOIN passkeys USING (credential_id) ORDER BY key_id`,
    ),
  );

  return {
    groups: groups.map((row) => ({
      groupID: row.group_id,
      shortID: row.short_id,
      name: row.name,
      isDefault: row.is_default,
      addedSequence: row.added_sequence,
      addedAtMs: row.added_at,
    })),
    entries: entries.map((row) => ({
      entryID: row.entry_id,
      account: row.account,
      kind: row.kind,
      groupID: row.group_id,
      isLocked: row.is_locked,
      isAssistantOwned: row.is_assistant_owned,
      sites: row.origins,
      username: row.username,
      labelKeyID: row.label_key_id,
      secretKeyID: row.secret_key_id,
      entryKeyID: row.entry_key_id,
      version: row.version,
      state: row.state,
      createdAtMs: row.created_at,
      isNoticed: row.is_noticed,
      isSignUp: row.added_state === 'pending',
      addedSequence: row.added_sequence,
      addedAtMs: row.added_at,
    })),
    lock:
      lock === undefined || lock === null
        ? null
        : {
            salt: lock.salt,
            publicKey: lock.public_key,
            recoveryKeyID: lock.recovery_key_id,
          },
    copies: copies.map((row) => ({
      passkeyID: row.passkey_id,
      keyID: row.key_id,
      isLive: row.is_live,
    })),
    wrapperCount: count.parse(source.get('SELECT count(*) AS count FROM locked_wrappers')).count,
    pageCount: count.parse(
      source.get(
        `SELECT count(*) AS count FROM records WHERE kind = 'account.fill_failed'
          AND json_extract(payload, '$.hasDump') = 1`,
      ),
    ).count,
  };
}
