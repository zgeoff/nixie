import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { ForgetResult, KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import type { ForgetRequest } from '../types.ts';

const DESCRIPTION = [
  'Forgets a subject for good: erases its events, every event copied from them, and the results of actions drawn from it.',
  'Use it when {{ owner.name }} asks nixie to forget something.',
  'It returns how many events and action results it erased. When mayLeaveQuotes is true, a record was damaged, so something that quotes the subject may stay. A forget has no undo.',
].join(' ');

const FORGET_IMPACT = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

export function buildForgetEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, ForgetRequest, ForgetResult> = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.forgetRequest,
    output: KERNEL_OP_SCHEMAS.forgetResult,
    impact: () => FORGET_IMPACT,
    describe: (request) => ({
      sentence: `Forget the ${request.subject.type} ${request.subject.id} and everything copied from it.`,
      fields: [],
    }),
    apply: async (tx, request) => {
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
