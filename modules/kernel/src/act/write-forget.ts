import { toTagged } from '@zgeoff/std';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ForgetResult } from '../types.ts';
import type { ActDeps, ForgetRequest } from './types.ts';

// Only the named action owns its pending sends and questions.
export async function writeForget(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: ForgetRequest,
): Promise<ForgetResult> {
  const subject = request.subject;

  // Closing an open question or send can settle the action. Erase that result with the action.
  if (subject.type === 'kernel.action') {
    const parts = deps.parts();

    await parts.sends.abandonForForget(ktx, toTagged<ActionID>(subject.id));
    await parts.questions.withdraw(ktx, { kind: 'forget', subject });
  }

  const erased = await deps.context.log.erase(ktx.tx, { subject }, request);

  if (erased.erasedEventIDs.length === 0) {
    return { erasedEvents: 0 };
  }

  const files = await deps.context.readPrivateFiles(ktx, subject);

  for (const file of files) {
    await deps.context.log.erase(ktx.tx, { subject: file }, request);
  }

  ktx.afterCommit(() => {
    void deps.context.store.scrub();
    deps.context.grants.abortRunning([subject, ...files], request.actionID);
  });

  return { erasedEvents: erased.erasedEventIDs.length };
}
