import { done, field } from '@heynixie/kernel';
import type { FeatureKit } from '@heynixie/kernel';
import { z } from 'zod';
import { readTurns } from '../reads/read-turns.ts';
import { TOOL_USE_OUTCOMES } from '../state/parse-loop-clear.ts';
import type { LoopScope } from '../types.ts';
import { THREAD_INPUT } from './thread-input.ts';

const TOOL = z.strictObject({
  name: z.string(),
  outcome: z.enum(TOOL_USE_OUTCOMES).nullable(),
  actionID: field.id('kernel.action').nullable(),
});

const COMPACTION = z.strictObject({
  cause: z.literal('threshold'),
  tokensBefore: z.int().nullable(),
  tokensAfter: z.int().nullable(),
});

const TURN = z.strictObject({
  turnID: z.string(),
  startedAtMs: field.time(),
  endedAtMs: field.time().nullable(),
  outcome: z.enum(['finished', 'interrupted', 'failed', 'limit']).nullable(),
  replyID: field.id('threads.message').nullable(),
  lastRequestID: z.string().exactOptional(),
  tools: z.array(TOOL).readonly(),
  context: z.strictObject({ tokens: z.int(), window: z.int() }).nullable(),
  failedSummaries: z.int(),
  compaction: COMPACTION.nullable(),
  shownItems: z.array(z.string()).readonly(),
});

// What each turn did, for the user's own client. It reads no words.
export function buildReadTurns(kit: FeatureKit<LoopScope>) {
  return kit.operation({
    description:
      'Reads what each turn of a thread did, oldest first: its tools and their outcomes, its reply, how full its context was, and the items it was shown.',
    input: z.strictObject({
      threadID: THREAD_INPUT,
      sinceMs: field
        .time()
        .describe(
          'Reads only the turns that ended after this time or began at it, and one that is still open.',
        ),
      untilMs: field
        .time()
        .describe('Reads only the turns that began before this time. Leave it out for all since.')
        .exactOptional(),
    }),
    output: z.array(TURN).readonly(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Read the turns of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const turns = await readTurns(tx, input);

      return done(turns);
    },
  });
}
