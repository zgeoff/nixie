import { readItemText } from '../item/read-item-text';
import { readNewestMessage } from '../message/read-newest-message';
import { requireItemNotPurging } from '../purge/require-item-not-purging';
import { writeRetirement } from '../retirement/write-retirement';
import { requireSelfNoteOnlyWrite } from '../subject/require-self-note-only-write';
import type { StoreParts } from '../types';
import { buildWriteNoticeKey } from './build-write-notice-key';
import type { RetireWrite, WrittenItem } from './types';

// Retires an item at once. The version keeps the sources of the version it retires.
export async function writeRetire(parts: StoreParts, request: RetireWrite): Promise<WrittenItem> {
  const item = await readItemText(parts, request.target, 'retire');

  requireSelfNoteOnlyWrite(request.caller, [item.subject]);

  const caller = request.caller;

  const newest = await readNewestMessage(parts.context.log, caller.thread);

  return writeRetirement(
    parts,
    {
      target: request.target,
      provenance: {
        origin: caller.origin,
        source: 'untrusted',
        taskID: caller.taskID,
        proposalID: null,
        checks: null,
        thread: caller.thread,
        model: caller.model,
      },
    },
    {
      noticeKey: buildWriteNoticeKey(caller, newest),
      requireInTransaction: (db) => requireItemNotPurging(db, request.target.itemID),
    },
  );
}
