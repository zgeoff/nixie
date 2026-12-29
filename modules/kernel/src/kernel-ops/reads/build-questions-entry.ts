import { buildToolName } from '../../host/build-tool-name.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import { isCausedBy } from '../../questions/decisions/is-caused-by.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Lists every proposal waiting for {{ owner.name }}, with its card text, tool, asker, whether it was seen and when it expires.',
  'Use it before proposing something that may already be waiting. To take back one you made, pass its shortID to proposals_withdraw.',
  'Only {{ owner.name }} can answer a proposal.',
].join(' ');

export function buildQuestionsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.questions'] = {
    description: DESCRIPTION,
    toolName: KERNEL_TOOL_NAMES['kernel.questions'],
    input: KERNEL_OP_SCHEMAS.questionsFilter,
    output: KERNEL_OP_SCHEMAS.questions,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the questions nixie asked.', fields: [] }),
    apply: async (tx, filter) => {
      const ktx = kit.enter(tx);
      const action = tx.action;

      const isProposalList =
        action.actor.id !== kit.context.yourActorID ||
        filter.by !== undefined ||
        filter.tool !== undefined;

      const query = isProposalList
        ? {
            ...filter,
            ...(filter.state === undefined && filter.questionID === undefined
              ? { state: 'open' as const }
              : {}),
            includeSeen: true as const,
          }
        : filter;

      const questions = await kit.parts().questions.read(ktx, query);

      if (!isProposalList || questions.length === 0) {
        return { kind: 'done', value: questions };
      }

      const proposals = [];

      for (const question of questions) {
        const isMine =
          question.actorID === action.actor.id &&
          action.cause.some((subject) => isCausedBy(question.cause, subject));

        const tool = buildToolName(
          question.operation,
          kit.context.operations.get(question.operation)?.operation.toolName,
        );

        if ((filter.by !== 'me' || isMine) && (filter.tool === undefined || filter.tool === tool)) {
          proposals.push({ ...question, tool });
        }
      }

      return { kind: 'done', value: proposals };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
