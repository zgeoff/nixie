import type { WriteTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';

export async function writeWidgetCall(tx: WriteTransaction, widget: string, sequence: number) {
  await sql`insert or ignore into project_copies (project_id, sequence)
     select ${widget}, sequence from records
     where sequence = ${sequence} and kind = 'tool_called'`.execute(tx);
}
