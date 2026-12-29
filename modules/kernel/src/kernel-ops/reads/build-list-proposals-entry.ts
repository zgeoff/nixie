import { z } from 'zod';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import { readWaitingQuestions } from '../../questions/read-waiting-questions.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const input = z.strictObject({
  by: z
    .enum(['me', 'others'])
    .exactOptional()
    .describe(
      'me for your proposals or others for proposals by other actors. Leave it out for all.',
    ),
  tool: z
    .string()
    .exactOptional()
    .describe('Only proposals for this tool, by its name. Leave it out for all tools.'),
});

const proposal = z.object({
  shortID: z.string(),
  tool: z.string(),
  actorID: z.string(),
  state: z.enum(['pending', 'deferred']),
  lapsesAt: z.string().nullable(),
  seen: z.string(),
  sentence: z.string(),
});

const output = z.object({ proposals: z.array(proposal) });

export function buildListProposalsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.list-proposals'] = {
    description: [
      "Lists the proposals waiting for {{ owner.name }}'s review, including those of other agents.",
      'Use it to see what already waits or find an ID for proposals_withdraw.',
      'Only {{ owner.name }} approves or declines a proposal.',
    ].join(' '),
    toolName: KERNEL_TOOL_NAMES['kernel.list-proposals'],
    input,
    output,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the proposals waiting for an answer.', fields: [] }),
    apply: async (tx, request) => {
      const entered = kit.enter(tx);

      const waiting = await readWaitingQuestions(entered, kit.context, undefined, undefined);

      const listings = new Map(
        tx.wired
          .readInstalled()
          .operations.map((entry) => [entry.operation, entry.toolName] as const),
      );

      const proposals: z.infer<typeof output>['proposals'] = [];

      for (const question of waiting) {
        const tool = listings.get(question.operation) ?? question.operation;
        const isOwn = question.actorID === tx.action.actor.id;

        if (
          (request.tool !== undefined && request.tool !== tool) ||
          (request.by === 'me' && !isOwn) ||
          (request.by === 'others' && isOwn)
        ) {
          continue;
        }

        const [card] = await kit
          .parts()
          .questions.read(entered, { questionID: question.questionID });

        proposals.push({
          shortID: question.shortID,
          tool,
          actorID: question.actorID,
          state:
            question.laterUntilMs !== null && question.laterUntilMs > tx.nowMs
              ? 'deferred'
              : 'pending',
          lapsesAt:
            question.expiresAtMs === null ? null : new Date(question.expiresAtMs).toISOString(),
          seen:
            question.seenAtMs === null
              ? 'not seen yet'
              : `seen ${new Date(question.seenAtMs).toISOString()}`,
          sentence:
            card?.description.kind === 'drawn'
              ? card.description.value.sentence
              : `A proposal to run ${tool}`,
        });
      }

      return { kind: 'done', value: { proposals } };
    },
  };

  return { operation, outside: null, impact: null };
}
