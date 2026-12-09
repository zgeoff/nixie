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

  // false for a password shorter than the minimum, which nixie can't redact; null where no secret is
  // open to measure: a card, a forgotten entry and a locked entry
  readonly isGuarded: boolean | null;
}

const originsSchema = z.array(z.string());

// Every entry with its label opened. The label key is the one thing a read opens, never a secret.
export async function readEntries(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  minChars: number,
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
        isGuarded: await readIsGuarded(log, row, { state, minChars }),
      };
    }),
  );
}

interface GuardedRow {
  readonly kind: string;
  readonly is_locked: number;
  readonly secret_key_id: string;
}

interface GuardedFacts {
  readonly state: VaultState;
  readonly minChars: number;
}

async function readIsGuarded(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  row: GuardedRow,
  facts: GuardedFacts,
): Promise<boolean | null> {
  if (row.kind === 'card' || row.is_locked === 1 || facts.state === 'forgotten') {
    return null;
  }

  const secret = await readSealedValue(log, row.secret_key_id, 'secret');

  return secret === null ? null : secret.length >= facts.minChars;
}
