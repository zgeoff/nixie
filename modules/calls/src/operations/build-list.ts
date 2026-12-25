import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALLS_PER_PAGE, CALL_ENDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { readReason } from '../state/read-reason.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({
  before: CALL_FIELDS.callID
    .exactOptional()
    .describe('The last call of the page before, for older ones. Leave it out for the newest.'),
  callID: CALL_FIELDS.callID.exactOptional().describe('One call, alone.'),
});

const listedCall = z.object({
  callID: CALL_FIELDS.callID,
  threadID: field.id('threads.thread').describe('Where threads_read opens every word.'),
  startedBy: z.enum(['user', 'assistant']),
  openedAtMs: field.time(),
  minutes: z.int().describe('How many minutes were charged, or 0 for a ring nobody answered.'),

  // null while it goes on.
  endedBy: z.enum(CALL_ENDS).nullable(),
  endedAtMs: field.time().nullable(),

  // null for a call the user started, and once it was forgotten.
  reason: field.modelText().nullable(),
});

const output = z.object({ calls: z.array(listedCall), hasMore: z.boolean() });

export function buildList(): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>> {
  return {
    description:
      'Lists the calls with {{ owner.name }}, newest first, 20 at a time, each with when it was, how it ended and the thread that holds every word. Use it to find what was said on an earlier call.',
    toolName: 'calls_list',
    input,
    content: [],
    output,
    impact: () => CALL_IMPACTS.reads,
    describe: () => ({ sentence: 'List the calls', fields: [] }),
    apply: async (tx, given) => {
      const newest = tx.db.selectFrom('calls_calls').selectAll().orderBy('opened_seq', 'desc');
      const one = given.callID;
      const before = given.before;
      const chosen = one === undefined ? newest : newest.where('call_id', '=', one);

      const page =
        before === undefined
          ? chosen
          : chosen.where('opened_seq', '<', (select) =>
              select.selectFrom('calls_calls').select('opened_seq').where('call_id', '=', before),
            );

      const rows = await page.limit(CALLS_PER_PAGE + 1).execute();

      const calls: z.infer<typeof listedCall>[] = [];

      for (const row of rows.slice(0, CALLS_PER_PAGE)) {
        calls.push({
          callID: toSubjectID(row.call_id, CALL_SUBJECT_TYPE),
          threadID: toSubjectID(row.thread_id, 'threads.thread'),
          startedBy: row.started_by === 'you' ? 'user' : 'assistant',
          openedAtMs: row.opened_at_ms,
          minutes: row.minutes,
          endedBy: row.ended_by,
          endedAtMs: row.ended_at_ms,
          reason: await readReason(tx, row),
        });
      }

      return done({ calls, hasMore: rows.length > CALLS_PER_PAGE });
    },
  };
}
