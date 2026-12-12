import { readItemText } from '../item/read-item-text';
import { readNewestMessage } from '../message/read-newest-message';
import { writePin } from '../pin/write-pin';
import type { StoreParts } from '../types';
import { MemoryStateError } from '../utils/error/memory-state-error';
import { isItemLapsed } from '../utils/item/is-item-lapsed';
import { buildWriteNoticeKey } from './build-write-notice-key';
import type { PinWrite, WrittenItem } from './types';

// Pins an item at once. A pin adds no text, so it cites no event.
export async function writePinItem(parts: StoreParts, request: PinWrite): Promise<WrittenItem> {
  const item = await readItemText(parts, request.target, 'pin');

  if (isItemLapsed({ state: 'active', until: item.until }, parts.context.clock.now())) {
    throw new MemoryStateError(request.target.itemID, 'pin', 'retired');
  }

  const written = { itemID: request.target.itemID, version: request.target.version };

  if (item.isPinned) {
    return written;
  }

  const caller = request.caller;

  const newest = await readNewestMessage(parts.context.log, caller.thread);

  await writePin(parts, {
    itemID: request.target.itemID,
    isPinned: true,
    version: request.target.version,
    provenance: {
      origin: caller.origin,
      source: 'untrusted',
      taskID: caller.taskID,
      proposalID: null,
      checks: null,
      thread: caller.thread,
      model: caller.model,
    },
    noticeKey: buildWriteNoticeKey(caller, newest),
  });

  return written;
}
