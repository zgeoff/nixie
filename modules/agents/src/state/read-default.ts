import type { AgentsReadTx } from './types.ts';

export async function readDefault(tx: AgentsReadTx): Promise<string | null> {
  const selected = await tx.db
    .selectFrom('agents_default')
    .select('agent_id')
    .where('slot', '=', 1)
    .executeTakeFirst();

  if (selected !== undefined) {
    return selected.agent_id;
  }

  const original = await tx.db
    .selectFrom('agents_identities')
    .select('agent_id')
    .where('is_original', '=', 1)
    .executeTakeFirst();

  return original?.agent_id ?? null;
}
