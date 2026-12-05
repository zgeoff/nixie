import type { Log } from '@heynixie/log/records';
import { z } from 'zod';
import { readSealedValue } from '../seal/read-sealed-value';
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
  readonly placeID: string | null;
  readonly state: VaultState;

  // a card's billing currency, null for any other entry
  readonly currency: string | null;
  readonly frameOrigins: readonly string[];

  // the name of a card's own spend budget, null for any other entry
  readonly budget: string | null;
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

  const names = new Map(groups.map((group) => [group.group_id, group.name]));

  return Promise.all(
    rows.map(async (row): Promise<ListedEntry> => {
      const state = row.state === 'pending' || row.state === 'ready' ? row.state : 'forgotten';

      return {
        account: row.account,
        kind: row.kind === 'card' ? 'card' : 'password',
        label: state === 'forgotten' ? null : await readSealedValue(log, row.label_key_id, 'label'),
        group: names.get(row.group_id) ?? '',
        isLocked: row.is_locked === 1,
        isAssistantOwned: row.is_assistant_owned === 1,
        origins: originsSchema.parse(JSON.parse(row.origins)),
        username: row.username,
        placeID: row.place_id,
        state,
        currency: row.currency,
        frameOrigins: originsSchema.parse(JSON.parse(row.frame_origins)),
        budget: row.budget,
      };
    }),
  );
}
