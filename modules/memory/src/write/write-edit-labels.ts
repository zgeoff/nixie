import { writeLabelEdit } from '../label/write-label-edit';
import { readNewestMessage } from '../message/read-newest-message';
import { requireItemNotPurging } from '../purge/require-item-not-purging';
import { requireSelfNoteOnlyWrite } from '../subject/require-self-note-only-write';
import type { MemoryTables, StoreParts } from '../types';
import { getRowSubject } from '../utils/get-row-subject';
import { requireItem } from '../utils/item/require-item';
import { buildWriteNoticeKey } from './build-write-notice-key';
import { requireNoInvisibleCharacters } from './require-no-invisible-characters';
import type { LabelEditWrite, WrittenItem } from './types';

// Applies a label-only edit at once. No event backs a label, so the write cites none.
export async function writeEditLabels(
  parts: StoreParts,
  request: LabelEditWrite,
): Promise<WrittenItem> {
  const log = parts.context.log;

  const item = await requireItem(log.writer.db.$extendTables<MemoryTables>(), {
    target: request.target,
    operation: 'edit',
    states: ['active', 'retired'],
  });

  requireSelfNoteOnlyWrite(request.caller, [getRowSubject(item)]);

  requireNoInvisibleCharacters([
    { name: 'gist', text: request.labels.gist },
    { name: 'topic', text: request.labels.topic },
    ...request.labels.triggers.map((trigger, index) => ({
      name: `triggers[${String(index)}]`,
      text: trigger,
    })),
  ]);

  const caller = request.caller;

  const newest = await readNewestMessage(log, caller.thread);

  return writeLabelEdit(
    parts,
    {
      target: request.target,
      labels: request.labels,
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
    },
    { requireInTransaction: (db) => requireItemNotPurging(db, request.target.itemID) },
  );
}
