import type { ThreadInbox } from './types.ts';

// The one inbox that owns the thread. Two owners of one thread is a wiring defect, so it throws.
export function findThreadInbox(
  inboxes: readonly ThreadInbox[],
  threadID: string,
): ThreadInbox | null {
  const owners = inboxes.filter((inbox) => inbox.owns(threadID));

  if (owners.length > 1) {
    throw new Error(`${owners.length} inboxes own the thread ${threadID}`);
  }

  return owners[0] ?? null;
}
