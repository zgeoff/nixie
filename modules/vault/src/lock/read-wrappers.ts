import type { VaultRowReader, VaultTables } from '../types';

export function readWrappers(reader: VaultRowReader, entryID: string) {
  return reader
    .$extendTables<VaultTables>()
    .selectFrom('locked_wrappers')
    .selectAll()
    .where('entry_id', '=', entryID)
    .execute();
}
