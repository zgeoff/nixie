import { done } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { MESSAGE_TYPE, READS_MOMENTS } from '../constants.ts';
import { edgeRef } from '../inputs/constants.ts';
import type { EdgeRef } from '../inputs/constants.ts';
import { readEdgeSeq } from '../stretch/resolve-stretch.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';

// The retired ones count too, because they still open.
export function buildListHolding(parts: MomentParts) {
  return parts.kit.operation({
    description: 'Lists the moments whose stretch has a message or a tool use.',
    input: z.strictObject({ subject: edgeRef.describe('The message, or the action it began.') }),
    output: z.strictObject({ momentIDs: z.array(momentIDOutput) }),
    impact: () => READS_MOMENTS,
    describe: () => ({ sentence: 'List the moments that hold a message', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const momentIDs =
        input.subject.type === MESSAGE_TYPE
          ? await readMessageHolders(tx, parts, input.subject)
          : await readActionHolders(tx, input.subject.id);

      return done({ momentIDs: momentIDs.map((id) => toMomentID(id)) });
    },
  });
}

// A message names no thread, so each thread that a moment is from is asked for it.
async function readMessageHolders(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  message: EdgeRef,
): Promise<readonly string[]> {
  const threads = await tx.db
    .selectFrom('moments_stretches')
    .select('thread_id')
    .distinct()
    .execute();

  for (const thread of threads) {
    const threadID = thread.thread_id;

    const seq = await readEdgeSeq(tx.wired, parts.options, threadID, message);

    if (seq !== null) {
      const rows = await tx.db
        .selectFrom('moments_stretches')
        .select('moment_id')
        .where('thread_id', '=', threadID)
        .where('first_seq', '<=', seq)
        .where('last_seq', '>=', seq)
        .orderBy('kept_seq')
        .execute();

      return rows.map((row) => row.moment_id);
    }
  }

  return [];
}

async function readActionHolders(
  tx: ReadTx<MomentScope>,
  actionID: string,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('moments_tool_uses as use')
    .innerJoin('moments_stretches as stretch', 'stretch.moment_id', 'use.moment_id')
    .select('stretch.moment_id')
    .where('use.action_id', '=', actionID)
    .whereRef('use.seq', '>=', 'stretch.first_seq')
    .whereRef('use.seq', '<=', 'stretch.last_seq')
    .orderBy('stretch.kept_seq')
    .execute();

  return rows.map((row) => row.moment_id);
}
