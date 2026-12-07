import { erasureStartedCodec } from '@heynixie/log/erasure';
import type { Projection } from '@heynixie/log/records';
import { z } from 'zod';
import { vaultEntryErasureKind } from '../erasure/vault-entry-erasure-kind';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { vaultEntryReadyCodec } from '../record/vault-entry-ready-codec';
import { vaultEntryUnsettledCodec } from '../record/vault-entry-unsettled-codec';
import { vaultGroupChangedCodec } from '../record/vault-group-changed-codec';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { vaultOriginAddedCodec } from '../record/vault-origin-added-codec';
import { vaultSecretChangedCodec } from '../record/vault-secret-changed-codec';
import type { VaultTables } from '../types';

const originsSchema = z.array(z.string());

// One row per entry, built from plain fields: no label and no secret. A forget that begins marks the
// entry forgotten and advances its removal counter, in the transaction that writes the start record,
// so a rebuild from the records keeps the entry forgotten.
export const vaultEntriesProjection: Projection = {
  table: 'vault_entries',
  keyColumn: 'entry_id',
  fold: async (tx, record) => {
    const tables = tx.$extendTables<VaultTables>();

    if (record.kind === vaultEntryAddedCodec.kind) {
      const added = vaultEntryAddedCodec.decode(record.payload);

      await tables
        .insertInto('vault_entries')
        .values({
          entry_id: added.entryID,
          account: added.account,
          kind: added.kind,
          group_id: added.groupID,
          is_locked: 0,
          is_assistant_owned: added.isAssistantOwned ? 1 : 0,
          origins: JSON.stringify(added.origins),
          place_id: added.placeID ?? null,
          username: added.username,
          label_key_id: added.labelKeyID,
          secret_key_id: added.secretKeyID,
          version: 1,
          state: added.state ?? 'ready',
          created_at: record.recordedAt.getTime(),
          is_noticed: 0,
          fingerprint: added.fingerprint ?? null,
          frame_origins: JSON.stringify(added.frameOrigins ?? []),
          currency: added.currency ?? null,
          budget: added.budget ?? null,
          entry_key_id: null,
          removal_counter: 0,
          updated_sequence: record.sequence,
        })

        // a replay of the same entry is a no-op, and an account that another entry holds throws
        .onConflict((conflict) => conflict.column('entry_id').doNothing())
        .execute();

      return [added.entryID];
    }

    if (record.kind === vaultSecretChangedCodec.kind) {
      const changed = vaultSecretChangedCodec.decode(record.payload);

      await tables
        .updateTable('vault_entries')
        .set({
          secret_key_id: changed.secretKeyID,
          version: changed.version,
          updated_sequence: record.sequence,
        })
        .where('entry_id', '=', changed.entryID)
        .where('state', '!=', 'forgotten')
        .execute();

      return [changed.entryID];
    }

    if (record.kind === vaultLockChangedCodec.kind) {
      const changed = vaultLockChangedCodec.decode(record.payload);

      await tables
        .updateTable('vault_entries')
        .set({
          is_locked: changed.isLocked ? 1 : 0,
          secret_key_id: changed.secretKeyID,
          entry_key_id: changed.entryKeyID ?? null,
          version: changed.version,
          updated_sequence: record.sequence,
        })
        .where('entry_id', '=', changed.entryID)
        .where('state', '!=', 'forgotten')
        .execute();

      return [changed.entryID];
    }

    if (record.kind === vaultOriginAddedCodec.kind) {
      const added = vaultOriginAddedCodec.decode(record.payload);

      const row = await tables
        .selectFrom('vault_entries')
        .select('origins')
        .where('entry_id', '=', added.entryID)
        .where('state', '!=', 'forgotten')
        .executeTakeFirst();

      if (row === undefined) {
        return [];
      }

      const origins = originsSchema.parse(JSON.parse(row.origins));
      const next = origins.includes(added.origin) ? origins : [...origins, added.origin];

      await tables
        .updateTable('vault_entries')
        .set({
          origins: JSON.stringify(next),
          version: added.version,
          updated_sequence: record.sequence,
        })
        .where('entry_id', '=', added.entryID)
        .execute();

      return [added.entryID];
    }

    if (record.kind === vaultGroupChangedCodec.kind) {
      const changed = vaultGroupChangedCodec.decode(record.payload);

      await tables
        .updateTable('vault_entries')
        .set({
          group_id: changed.groupID,
          version: changed.version,
          updated_sequence: record.sequence,
        })
        .where('entry_id', '=', changed.entryID)
        .where('state', '!=', 'forgotten')
        .execute();

      return [changed.entryID];
    }

    if (record.kind === vaultEntryReadyCodec.kind) {
      const ready = vaultEntryReadyCodec.decode(record.payload);

      await tables
        .updateTable('vault_entries')
        .set({ state: 'ready', updated_sequence: record.sequence })
        .where('entry_id', '=', ready.entryID)
        .where('state', '=', 'pending')
        .execute();

      return [ready.entryID];
    }

    if (record.kind === vaultEntryUnsettledCodec.kind) {
      const unsettled = vaultEntryUnsettledCodec.decode(record.payload);

      await tables
        .updateTable('vault_entries')
        .set({ is_noticed: 1, updated_sequence: record.sequence })
        .where('entry_id', '=', unsettled.entryID)
        .where('state', '=', 'pending')
        .execute();

      return [unsettled.entryID];
    }

    if (record.kind === erasureStartedCodec.kind) {
      const started = erasureStartedCodec.decode(record.payload);

      if (started.kind !== vaultEntryErasureKind) {
        return [];
      }

      const row = await tables
        .selectFrom('vault_entries')
        .select(['removal_counter', 'version'])
        .where('entry_id', '=', started.targetID)
        .executeTakeFirst();

      if (row === undefined) {
        return [];
      }

      await tables
        .updateTable('vault_entries')
        .set({
          state: 'forgotten',
          is_locked: 0,
          entry_key_id: null,
          removal_counter: row.removal_counter + 1,
          version: row.version + 1,
          updated_sequence: record.sequence,
        })
        .where('entry_id', '=', started.targetID)
        .execute();

      return [started.targetID];
    }

    return [];
  },
};
