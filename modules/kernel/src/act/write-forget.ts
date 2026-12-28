import { toTagged } from '@zgeoff/std';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ForgetResult } from '../types.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import type { ActDeps, ForgetRequest } from './types.ts';
import { writeSettled } from './write-settled.ts';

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
    const actionID = toTagged<ActionID>(subject.id);

    await parts.sends.abandonForForget(ktx, actionID);
    await parts.questions.withdraw(ktx, { kind: 'forget', subject });

    // An approved action can still be preparing and a send can still be out. Close the
    // action before erasing it so neither a retry nor Activity waits for a new result.
    const action = await ktx.db
      .selectFrom('kernel_actions')
      .select('state')
      .where('action_id', '=', actionID)
      .executeTakeFirst();

    if (action?.state === 'preparing' || action?.state === 'asked' || action?.state === 'sending') {
      await writeSettled(ktx, actionID, { kind: 'failed', actionID, reason: FORGOTTEN_REASON }, []);
    }
  }

  // The owner may need its projection to identify private files from an older store.
  const attachments = await deps.context.readPrivateFiles(ktx, subject);
  const erased = await deps.context.log.erase(ktx.tx, { subject }, request);

  if (erased.erasedEventIDs.length === 0 && attachments.length === 0) {
    return { erasedEvents: 0 };
  }

  let erasedEvents = erased.erasedEventIDs.length;

  for (const attachment of attachments) {
    const removed = await deps.context.log.erase(ktx.tx, { subject: attachment }, request);

    erasedEvents += removed.erasedEventIDs.length;
  }

  ktx.afterCommit(() => {
    void deps.context.store.scrub();

    if (subject.type === 'kernel.action' && subject.id !== request.actionID) {
      deps.context.grants.abortAction(toTagged<ActionID>(subject.id));
    }
  });

  return { erasedEvents };
}
