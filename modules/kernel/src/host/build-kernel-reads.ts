import invariant from 'tiny-invariant';
import { readActionWork } from '../act/read-action-work.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import { writeStopCause } from '../act/write-stop-cause.ts';
import { writeActor } from '../actors/write-actor.ts';
import { systemActor } from '../authoring/system-actor.ts';
import { readStatus } from '../kernel-ops/reads/read-status.ts';
import { readAskedAction } from '../questions/read-asked-action.ts';
import { readWaitingQuestions } from '../questions/read-waiting-questions.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildKernelReadTx } from '../transactions/build-kernel-write-tx.ts';
import type { KernelBindings, WiredRead, WiredTx } from '../types.ts';
import type { OpenedKernel } from './open-kernel.ts';

export function buildKernelReads(
  opened: OpenedKernel,
  capability: KernelBindings['capability'],
): KernelBindings {
  const context = opened.context;
  const directory = context.actors;
  const wired = opened.env.wired;

  const enter = (caller: WiredRead) =>
    buildKernelReadTx(wired.readRead(caller), {
      owner: KERNEL_OWNER,
      nowMs: context.clock.now(),
    });

  const write = (caller: WiredTx) => {
    const facts = wired.readFacts(caller);

    return opened.enterWrite(
      wired.readWrite(caller),
      facts?.actorID ?? systemActor('kernel').id,
      facts?.nowMs ?? context.clock.now(),
    );
  };

  return {
    capability,
    createActor: async (caller, label) => {
      const ktx = write(caller);
      const id = ktx.newID();
      const subject = { type: 'kernel.actor', id };

      const state = await context.log.readSubjectState(ktx.tx, subject);

      invariant(
        state === 'unknown' && !directory.has(id),
        'the ID source supplies distinct actor IDs',
      );

      return writeActor(ktx, { id, label });
    },
    retireActor: async (caller, id) => {
      const ktx = write(caller);
      const cause = { type: 'kernel.actor', id };

      // A registration in this same transaction reaches the directory only at commit.
      if (!directory.has(id) && (await context.log.readSubjectState(ktx.tx, cause)) !== 'present') {
        return 'missing';
      }

      if ((await readStoppedCause(ktx, [cause])) === null) {
        await writeStopCause(opened, ktx, cause);
      }

      return 'retired';
    },
    readWaitingQuestions: (caller, withdrawnBy, viewerID) =>
      readWaitingQuestions(enter(caller), context, withdrawnBy, {
        actionBeingDescribed: wired.readFacts(caller)?.actionID,
        viewerID,
      }),
    readAskedAction: async (caller, from) => {
      const asked = await readAskedAction(
        enter(caller),
        { parts: opened.parts, operations: context.operations },
        from,
      );

      if (asked !== null) {
        wired.readFacts(caller)?.reads?.push({ type: 'kernel.action', id: asked.actionID });
      }

      return asked;
    },
    readActionWork: (caller, actionID) => readActionWork(enter(caller), actionID),
    readStatus: () => context.read((ktx) => readStatus(ktx, context)),
  };
}
