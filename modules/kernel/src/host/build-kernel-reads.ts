import { readActionWork } from '../act/read-action-work.ts';
import { readStatus } from '../kernel-ops/reads/read-status.ts';
import { readAskedAction } from '../questions/read-asked-action.ts';
import { readWaitingQuestions } from '../questions/read-waiting-questions.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildKernelReadTx } from '../transactions/build-kernel-write-tx.ts';
import type { KernelReads, WiredRead } from '../types.ts';
import type { OpenedKernel } from './open-kernel.ts';

// What the kernel's own ports read, each inside its caller's transaction.
export function buildKernelReads(opened: OpenedKernel): KernelReads {
  const context = opened.context;
  const wired = opened.env.wired;

  const enter = (caller: WiredRead) =>
    buildKernelReadTx(wired.readRead(caller), {
      owner: KERNEL_OWNER,
      nowMs: context.clock.now(),
    });

  return {
    readWaitingQuestions: (caller) => readWaitingQuestions(enter(caller), context),
    readAskedAction: async (caller, questionID) => {
      const asked = await readAskedAction(
        enter(caller),
        { parts: opened.parts, operations: context.operations },
        questionID,
      );

      // The input holds the action's words, so a forget of it reaches the result of its reader.
      if (asked !== null) {
        wired.readFacts(caller)?.reads?.push({ type: 'kernel.action', id: asked.actionID });
      }

      return asked;
    },
    readActionWork: (caller, actionID) => readActionWork(enter(caller), actionID),
    readStatus: () => context.read((ktx) => readStatus(ktx, context)),
  };
}
