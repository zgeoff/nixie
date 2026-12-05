import type { VaultRowReader, VaultState, VaultTables } from '../types';
import { parseOrigins } from './parse-origins';

// What a tool call reads about an entry before the decision and before each attempt. It holds no
// secret.
export interface EntryFacts {
  readonly entryID: string;
  readonly account: string;
  readonly kind: 'password' | 'card';
  readonly state: VaultState;
  readonly version: number;
  readonly origins: readonly string[];
  readonly username: string | null;
  readonly isAssistantOwned: boolean;
  readonly isLocked: boolean;
  readonly placeID: string | null;

  // a card's own fields; null or empty for a password entry
  readonly fingerprint: string | null;
  readonly frameOrigins: readonly string[];
  readonly currency: string | null;
  readonly budget: string | null;

  // the group's short ID, which a rule names, and its name, which a card shows
  readonly groupShortID: string;
  readonly groupName: string;
}

export async function readEntryFacts(
  reader: VaultRowReader,
  account: string,
): Promise<EntryFacts | null> {
  const db = reader.$extendTables<VaultTables>();

  const row = await db
    .selectFrom('vault_entries')
    .selectAll()
    .where('account', '=', account)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const group = await db
    .selectFrom('vault_groups')
    .select(['short_id', 'name'])
    .where('group_id', '=', row.group_id)
    .executeTakeFirst();

  return {
    entryID: row.entry_id,
    account: row.account,
    kind: row.kind === 'card' ? 'card' : 'password',
    state: row.state === 'pending' || row.state === 'ready' ? row.state : 'forgotten',
    version: row.version,
    origins: parseOrigins(row.origins),
    username: row.username,
    isAssistantOwned: row.is_assistant_owned === 1,
    isLocked: row.is_locked === 1,
    placeID: row.place_id,
    fingerprint: row.fingerprint,
    frameOrigins: parseOrigins(row.frame_origins),
    currency: row.currency,
    budget: row.budget,
    groupShortID: group?.short_id ?? '',
    groupName: group?.name ?? '',
  };
}
