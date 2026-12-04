import { readRecordKeys } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import { z } from 'zod';
import { openValue } from '../seal/seal-value';
import { readSealed } from '../store/read-sealed';
import type { VaultState, VaultTables } from '../types';

export interface ListedEntry {
  readonly account: string;
  readonly kind: 'password' | 'card';

  // null for a forgotten entry, whose label key is gone
  readonly label: string | null;
  readonly group: string;
  readonly isLocked: boolean;
  readonly isAssistantOwned: boolean;
  readonly origins: readonly string[];
  readonly username: string | null;
  readonly state: VaultState;
}

const originsSchema = z.array(z.string());

// Every entry with its label opened. The label key is the one thing a read opens, never a secret.
export async function readEntries(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
): Promise<readonly ListedEntry[]> {
  const db = log.writer.db.$extendTables<VaultTables>();

  const rows = await db
    .selectFrom('vault_entries')
    .selectAll()
    .orderBy('updated_sequence')
    .execute();

  const groups = await db.selectFrom('vault_groups').select(['group_id', 'name']).execute();

  const keys = await readRecordKeys(
    log,
    rows.map((row) => row.label_key_id),
  );

  const names = new Map(groups.map((group) => [group.group_id, group.name]));

  return Promise.all(
    rows.map(async (row): Promise<ListedEntry> => {
      const state = row.state === 'pending' || row.state === 'ready' ? row.state : 'forgotten';
      const key = keys.get(row.label_key_id) ?? null;

      const sealed = await readSealed(log, row.label_key_id);

      return {
        account: row.account,
        kind: row.kind === 'card' ? 'card' : 'password',
        label:
          state === 'forgotten' || key === null || sealed === null
            ? null
            : await openValue(key, { keyID: row.label_key_id, column: 'label' }, sealed).catch(
                () => null,
              ),
        group: names.get(row.group_id) ?? '',
        isLocked: row.is_locked === 1,
        isAssistantOwned: row.is_assistant_owned === 1,
        origins: originsSchema.parse(JSON.parse(row.origins)),
        username: row.username,
        state,
      };
    }),
  );
}
