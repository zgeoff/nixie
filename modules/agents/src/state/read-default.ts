import type { AgentsReadTx } from './types.ts';

export async function readDefault(tx: AgentsReadTx): Promise<string | null> {
  const selected = await tx.db
    .selectFrom('agents_default')
    .select('agent_id')
    .where('slot', '=', 1)
    .executeTakeFirst();

  return selected?.agent_id ?? null;
}
