import type { Log, LogTables } from '@heynixie/log/records';

export async function readLastSequence(log: Pick<Log, 'writer'>): Promise<number> {
  const row = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((builder) => builder.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return row?.last ?? 0;
}
