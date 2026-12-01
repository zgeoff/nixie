import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { turnedOffCodec } from '../record/turned-off-codec';
import { turnedOnCodec } from '../record/turned-on-codec';
import type { ServiceContext } from '../service-context';
import type { ConnectionTables, TurnConnectionResult } from '../types';

interface ConnectionOffChange {
  readonly isOff: boolean;
  readonly guard: WriteGuard | undefined;
}

// Off keeps the grant, the tokens and the keys, and advances no removal counter, so on needs no
// new consent. A connection whose forget has begun is never changed, and a change to the state it
// holds writes nothing. A guard that refuses, in the same transaction, changes nothing.
export function writeConnectionOff(
  context: ServiceContext,
  shortID: string,
  change: ConnectionOffChange,
): Promise<TurnConnectionResult> {
  const isOff = change.isOff;

  return withWriteTransaction(context.log.writer, async (tx): Promise<TurnConnectionResult> => {
    if (change.guard !== undefined && !(await change.guard(tx))) {
      return { kind: 'refused' };
    }

    const tables = tx.$extendTables<ConnectionTables>();

    const row = await tables
      .selectFrom('connections')
      .select(['connection_id', 'binding', 'turned_off_at'])
      .where('short_id', '=', shortID)
      .where('token_fingerprint', 'is not', null)
      .executeTakeFirst();

    if (row?.binding !== 'enabled') {
      return { kind: 'connection_not_found' };
    }

    if ((row.turned_off_at !== null) === isOff) {
      return { kind: 'unchanged' };
    }

    await tables
      .updateTable('connections')
      .set({ turned_off_at: isOff ? context.now() : null })
      .where('connection_id', '=', row.connection_id)
      .where('binding', '=', 'enabled')
      .execute();

    const codec = isOff ? turnedOffCodec : turnedOnCodec;

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: codec.kind,
        definitions: context.definitions(),
        payload: codec.encode({ connection: row.connection_id }),
      },
    ]);

    return { kind: 'changed' };
  });
}
