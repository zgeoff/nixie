import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { parseNoticesInput } from '../inputs/parse-notices-input.ts';
import { parseChangeRow } from '../state/parse-change-row.ts';
import type { ChangeRow, MemoryNotice, NoticesInput, NoticesOutput } from '../types.ts';
import { readItemContent } from './read-item-content.ts';
import { readItem } from './read-item.ts';
import { readShownSources } from './read-shown-sources.ts';
import { readUndoState } from './read-undo-state.ts';

// Lists, newest first, each change to memory that an actor other than the owner made, with the
// item's text at that version, the events it cites, and whether undo would still reverse it. A
// forgotten item leaves no notice.
export function buildNotices(): Operation<NoticesInput, NoticesOutput> {
  return operation<NoticesInput, NoticesOutput>({
    parse: parseNoticesInput,

    run(tx, input) {
      const notices = tx
        .all(
          'SELECT * FROM memory_changes WHERE is_notice = 1 ORDER BY seq DESC LIMIT ?',
          input.limit,
        )
        .flatMap((row) => readNotice(tx, parseChangeRow(row)) ?? []);

      return { kind: 'notices', notices };
    },
  });
}

function readNotice(tx: WriteTx, change: ChangeRow): MemoryNotice | undefined {
  const item = readItem(tx, change.itemID);

  if (item === undefined || item.state === 'forgotten') {
    return undefined;
  }

  const version = tx.get(
    'SELECT event_id FROM memory_versions WHERE item_id = ? AND version = ?',
    change.itemID,
    change.version,
  );

  const eventID = version?.['event_id'];
  const content = typeof eventID === 'string' ? readItemContent(tx, eventID) : null;

  return {
    noticeID: change.eventID,
    seq: change.seq,
    atMs: change.atMs,
    actorID: change.actorID,
    itemID: item.itemID,
    shortID: item.shortID,
    change: change.change,
    version: change.version,
    text: content?.text ?? null,
    sources: content === null ? [] : readShownSources(tx, content.eventIDs),
    state: item.state,
    undo: readUndoState(tx, change),
  };
}
