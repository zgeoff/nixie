import { sql } from 'kysely';
import { withWriteTransaction } from '../record/with-write-transaction';
import type { Writer } from '../types';

export async function seedLegacyRegion(writer: Writer) {
  await withWriteTransaction(writer, async (tx) => {
    await sql`insert into device_regions values ('hall','weather',5)`.execute(tx);
  });
}
