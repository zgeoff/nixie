import { LEGACY_THREADS_CONVERTED } from '@heynixie/conversation';
import { EVENTS_OWNER } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';

export async function readNeedsThreadUpgrade(
  tx: ReadTransaction,
): Promise<'convert' | 'mark' | 'none'> {
  const db = EVENTS_OWNER.toTables(tx);

  const tables = await db.introspection.getTables();

  if (!tables.some((table) => table.name === 'tasks_tasks')) {
    return 'none';
  }

  const completed = await db
    .selectFrom('events_log')
    .select('seq')
    .where('kind', '=', LEGACY_THREADS_CONVERTED)
    .executeTakeFirst();

  if (completed !== undefined) {
    return 'none';
  }

  if (!tables.some((table) => table.name === 'conversation_history_imports')) {
    return 'convert';
  }

  const legacy = await db
    .selectFrom('events_log')
    .select('seq')
    .where((query) =>
      query.or([query('kind', 'like', 'tasks.%'), query('kind', 'like', 'reminders.%')]),
    )
    .executeTakeFirst();

  return legacy === undefined ? 'mark' : 'convert';
}
