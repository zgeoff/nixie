import type { createConversation } from '@heynixie/conversation';
import type { WiredTx } from '@heynixie/kernel';
import type { buildNixieTasks } from '../tasks/build-nixie-tasks.ts';

export async function openNixieConversation(
  wired: WiredTx,
  conversation: Pick<ReturnType<typeof createConversation>, 'open' | 'importWakeLimit'>,
  tasks: Pick<ReturnType<typeof buildNixieTasks>, 'readWakeLimitSnapshot'>,
): Promise<void> {
  const previousLimit = wired.readInstalled().subjectTypes.has('tasks.task')
    ? await tasks.readWakeLimitSnapshot(wired)
    : null;

  if (previousLimit !== null) {
    await conversation.importWakeLimit(wired, previousLimit);
  }

  await conversation.open(wired);
}
