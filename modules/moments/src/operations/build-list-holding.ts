import { done, field } from '@heynixie/kernel';
import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { ACTION_TYPE, MESSAGE_TYPE, READS_MOMENTS } from '../constants.ts';
import { edgeRef } from '../inputs/constants.ts';
import type { EdgeRef } from '../inputs/constants.ts';
import { readEdgeSeq } from '../stretch/resolve-stretch.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';

// The retired ones count too, because they still open. An item that a moment links to is in no
// stretch, and a kept tool use may still hold its words.
export function buildListHolding(parts: MomentParts) {
  const heldRef = field.subject([MESSAGE_TYPE, ACTION_TYPE, ...parts.options.linksTo]);

  return parts.kit.operation({
    description:
      'Lists the moments whose stretch has a message or a tool use, and says whether any moment keeps the words of a tool use.',
    input: z.strictObject({
      subject: heldRef.describe('The message, the action, or an item that a moment can link to.'),
    }),
    output: z.strictObject({ momentIDs: z.array(momentIDOutput), hasToolUses: z.boolean() }),
    impact: () => READS_MOMENTS,
    describe: () => ({ sentence: 'List the moments that hold a message', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const momentIDs = await readHolders(tx, parts, input.subject);
      const hasToolUses = await readHasToolUses(tx);

      return done({ momentIDs: momentIDs.map((id) => toMomentID(id)), hasToolUses });
    },
  });
}

async function readHolders(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  subject: SubjectRef,
): Promise<readonly string[]> {
  if (subject.type === ACTION_TYPE) {
    const held = await readActionHolders(tx, subject.id);

    return held;
  }

  const message = edgeRef.safeParse(subject);

  return message.success ? readMessageHolders(tx, parts, message.data) : [];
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

// One with no outcome keeps its name alone. A forget of a moment takes its rows.
async function readHasToolUses(tx: ReadTx<MomentScope>): Promise<boolean> {
  const row = await tx.db
    .selectFrom('moments_tool_uses')
    .select('seq')
    .where('outcome', 'is not', null)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
