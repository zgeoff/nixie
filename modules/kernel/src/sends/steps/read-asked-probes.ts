import { sql } from 'kysely';
import type { EventLog } from '../../core-tier/types.ts';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import { parseJSONText } from '../../questions/decisions/parse-json-text.ts';
import { QUESTION_SCHEMAS } from '../../questions/question-schemas.ts';
import type { ProbeCheck } from '../../types.ts';
import { readSendChecks } from './read-send-checks.ts';

// The checks the latest question about the send named, so asking again loses none to a record damaged
// since. An older question kept none, and then the send's own record says them. The rows keep the order the
// questions were raised in, also after the clock moves back.
export async function readAskedProbes(
  ktx: KernelWriteTx,
  log: EventLog,
  sendID: string,
): Promise<readonly ProbeCheck[]> {
  const asked = await ktx.db
    .selectFrom('kernel_questions')
    .select('reason_json')
    .where('send_id', '=', sendID)
    .where('reason', '=', 'unknown-send')
    .orderBy(sql`rowid`, 'desc')
    .executeTakeFirst();

  const reason =
    asked === undefined ? null : parseJSONText(asked.reason_json, QUESTION_SCHEMAS.clearReason);

  if (reason?.kind === 'unknown-send' && reason.probes !== undefined) {
    return reason.probes;
  }

  const checks = await readSendChecks(ktx, log, sendID);

  return checks.probes;
}
