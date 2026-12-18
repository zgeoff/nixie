import { done, meaning } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { ItemRead } from '@heynixie/versions';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { DEFAULT_NOTICE_LIMIT, MEMORY_ITEM_TYPE, READS_MEMORY } from '../../constants.ts';
import { noticesInput } from '../../inputs/notices-input.ts';
import type { NoticesInput } from '../../inputs/notices-input.ts';
import type { MemoryItems, StoredBody } from '../../items/build-memory-items.ts';
import { readShownSources } from '../../items/read-shown-sources.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryChange, MemoryScope } from '../../types.ts';
import { shownSourceOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { pickUndoState } from './pick-undo-state.ts';
import { readItemChanges } from './read-item-changes.ts';

const noticeOutput = z.object({
  // the ID of the change, which memory.undo takes
  noticeID: z.string(),
  seq: z.int(),
  atMs: meaning.time(),
  actorID: z.string(),
  itemID: meaning.id('memory.item'),
  shortID: z.string(),
  change: z.enum(['remembered', 'edited', 'retired', 'restored', 'pinned', 'unpinned']),
  version: z.int(),
  text: z.string().nullable(),
  sources: z.array(shownSourceOutput),
  state: z.enum(['active', 'retired']),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

const noticesOutput = z.object({ kind: z.literal('notices'), notices: z.array(noticeOutput) });

type Notice = z.infer<typeof noticeOutput>;

// Lists, newest first, each change to memory that an actor other than the owner made, with the
// item's text at that version, the subjects it cites, and whether undo would still reverse it. A
// forgotten item leaves no notice.
export function buildNotices(
  parts: MemoryParts,
): Operation<MemoryScope, NoticesInput, z.infer<typeof noticesOutput>> {
  return {
    description:
      "Lists the changes to memory that an actor other than the owner made, newest first, each with the item's text at that version, its sources, and whether undo would still reverse it.",
    input: noticesInput,
    output: noticesOutput,
    impact: () => READS_MEMORY,
    describe: () => ({
      sentence: 'List the memory notices',
      fields: [],
      approvingChangesNothing: true,
    }),
    sources: (output) =>
      output.notices.map((notice) => ({ type: MEMORY_ITEM_TYPE, id: notice.itemID })),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('memory_notices')
        .selectAll()
        .orderBy('seq', 'desc')
        .limit(input.limit ?? DEFAULT_NOTICE_LIMIT)
        .execute();

      const reads = await parts.items.readMany(
        tx,
        rows.map((row) => ({ type: MEMORY_ITEM_TYPE, id: row.item_id })),
      );

      const notices: Notice[] = [];

      for (const [index, row] of rows.entries()) {
        const notice = await readNotice(tx, parts.items, row, reads[index]);

        if (notice !== null) {
          notices.push(notice);
        }
      }

      return done({ kind: 'notices', notices } as const);
    },
  };
}

async function readNotice(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  row: Pick<MemoryScope['tables']['memory_notices'], 'change_id' | 'item_id'>,
  current: ItemRead<StoredBody> | undefined,
): Promise<Notice | null> {
  const changeID = row.change_id;
  const itemID = row.item_id;
  const subject = { type: MEMORY_ITEM_TYPE, id: itemID };

  const changes = await readItemChanges(tx, itemID);

  const change = changes.find((candidate) => candidate.change_id === changeID);

  if (current?.kind !== 'found' || change === undefined) {
    return null;
  }

  const atVersion = await items.read(tx, subject, change.version);

  const body = atVersion.kind === 'found' ? atVersion.item.body : null;

  return {
    noticeID: changeID,
    seq: change.seq,
    atMs: change.at_ms,
    actorID: change.actor_id,
    itemID: toItemID(itemID),
    shortID: current.item.shortID,
    change: pickNoticeChange(change.kind, change.is_on),
    version: change.version,
    text: body?.text ?? null,
    sources: body === null ? [] : [...(await readShownSources(tx, body.sources))],
    state: current.item.state,
    undo: pickUndoState(changeID, changes),
  };
}

function pickNoticeChange(
  kind: 'write' | 'edit' | 'retire' | 'restore' | 'flag',
  isOn: number | null,
): MemoryChange {
  return match(kind)
    .returnType<MemoryChange>()
    .with('write', () => 'remembered')
    .with('edit', () => 'edited')
    .with('retire', () => 'retired')
    .with('restore', () => 'restored')
    .with('flag', () => (isOn === 1 ? 'pinned' : 'unpinned'))
    .exhaustive();
}
