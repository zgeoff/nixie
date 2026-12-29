import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { describeForgetRefusal } from './describe-forget-refusal.ts';
import { readForgetRefusal } from './read-forget-refusal.ts';

const DESCRIPTION = [
  'Forgets one subject and its history.',
  'Use it when {{ owner.name }} asks nixie to forget something.',
  'It returns how many events it erased. Other items and earlier conversations stay. You cannot undo this.',
].join(' ');

const FORGET_IMPACT = {
  changesData: true,
  undoable: false,
  destinations: [],
} as const;

export function buildForgetEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.forget'] = {
    toolName: KERNEL_TOOL_NAMES['kernel.forget'],
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.forgetRequest,
    output: KERNEL_OP_SCHEMAS.forgetResult,
    refusal: KERNEL_OP_SCHEMAS.forgetRefusal,
    describeRefusal: describeForgetRefusal,
    check: async (request, tx) => {
      const refused = await readForgetRefusal(kit.enterRead(tx), kit.context, request.subject);

      return refused ?? undefined;
    },

    impact: (request) => ({
      ...FORGET_IMPACT,
      widensAccess: kit.context.forgetKinds.get(request.subject.type) === 'widens',
    }),
    describe: (request) => ({
      sentence: `Forget the ${request.subject.type} ${request.subject.id} permanently.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const refused = await readForgetRefusal(kit.enterRead(tx), kit.context, request.subject);

      if (refused !== null) {
        return refused;
      }

      const forgotten = await kit.parts().actions.forget(kit.enter(tx), {
        subject: request.subject,
        actorID: tx.action.actor.id,
        atMs: tx.nowMs,
        actionID: tx.action.id,
      });

      return { kind: 'done', value: forgotten };
    },
  };

  return { operation, outside: null, impact: null };
}
