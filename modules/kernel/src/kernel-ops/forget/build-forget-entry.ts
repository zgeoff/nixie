import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelOperationEntry, KernelOpsKit, KernelReadTx } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { describeForgetRefusal } from './describe-forget-refusal.ts';
import { readForgetRefusal } from './read-forget-refusal.ts';

const DESCRIPTION = [
  'Forgets a subject for good: erases its events, every event that copies or quotes them, and the results of actions drawn from it.',
  'Use it when {{ owner.name }} asks nixie to forget something.',
  'It returns how many events and action results it erased. When mayLeaveQuotes is true, a record was damaged, so something that quotes the subject may stay. A forget has no undo.',
].join(' ');

const FORGET_IMPACT = {
  changesData: true,
  undoable: false,
  destinations: [],
} as const;

export function buildForgetEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.forget'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.forgetRequest,
    output: KERNEL_OP_SCHEMAS.forgetResult,
    refusal: KERNEL_OP_SCHEMAS.forgetRefusal,
    describeRefusal: describeForgetRefusal,
    check: async (request, tx) => {
      const refused = await readForgetRefusal(kit.enterRead(tx), kit.context, request.subject);

      return refused ?? undefined;
    },
    impact: async (request, tx) => ({
      ...FORGET_IMPACT,
      widensAccess: await readForgetWidens(kit, kit.enterRead(tx), request.subject),
    }),
    describe: (request) => ({
      sentence: `Forget the ${request.subject.type} ${request.subject.id} and everything copied from it.`,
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

// Only the feature that owns the subject knows. A subject of a feature that is left out lets nothing
// more through, because none of its actions can run.
function readForgetWidens(
  kit: KernelOpsKit,
  ktx: KernelReadTx,
  named: SubjectRef,
): Promise<boolean> {
  const [owner = ''] = named.type.split('.');
  const readWidens = kit.context.forgetWidens.get(owner);

  return readWidens === undefined
    ? Promise.resolve(false)
    : readWidens(kit.featureRead(ktx, owner, []), { type: named.type, id: named.id });
}
