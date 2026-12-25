import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_CODING, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingScope } from '../types.ts';

const listInput = z.strictObject({
  ended: z
    .boolean()
    .exactOptional()
    .describe('true for the sessions that ended or were let go, in place of the ones at work.'),
});

const listed = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  name: field.outsideText(),
  state: z.enum(['starting', 'running', 'waiting', 'idle', 'ended', 'gone', 'failed', 'lost']),
  how: z.enum(['started', 'joined']),
  lastEventAtMs: field.time().nullable(),
});

const listOutput = z.object({ sessions: z.array(listed) });

export function buildList(): Operation<
  CodingScope,
  z.output<typeof listInput>,
  z.output<typeof listOutput>
> {
  return {
    description:
      'Lists the coding sessions that nixie follows, each with its state and whether nixie started or joined it. To find one that nixie does not follow, use coding_find_sessions.',
    input: listInput,
    output: listOutput,
    impact: () => ({ ...CHANGES_CODING, changesData: false }),
    describe: () => ({ sentence: 'List the coding sessions', fields: [] }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('coding_sessions')
        .selectAll()
        .where('how', '<>', 'found')
        .orderBy('since_ms', 'desc')
        .orderBy('session_id')
        .execute();

      const shown = rows.filter(
        (row) => (row.is_followed === 1 || row.state === 'starting') === (input.ended !== true),
      );

      const words = await readSessionWords(tx, shown);

      return done({
        sessions: shown.map((row) => ({
          codingID: toCodingID(row.session_id),
          name: words.get(row.session_id)?.name ?? '',
          state: row.state,
          how: row.how === 'joined' ? ('joined' as const) : ('started' as const),
          lastEventAtMs: row.last_event_at_ms,
        })),
      });
    },
  };
}
