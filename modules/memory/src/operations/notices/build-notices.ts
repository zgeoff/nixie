import { done, field } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { heldItemFields, requireReach } from '@heynixie/versions';
import type { HeldItem, ItemRead } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { DEFAULT_NOTICE_LIMIT, MEMORY_ITEM_TYPE, READS_MEMORY } from '../../constants.ts';
import { noticesInput } from '../../inputs/notices-input.ts';
import type { NoticesInput } from '../../inputs/notices-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { readAboutName } from '../../items/read-about-name.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import { readShownSources } from '../../items/read-shown-sources.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryChange, MemoryScope } from '../../types.ts';
import { shownSourceOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { pickUndoState } from './pick-undo-state.ts';
import { readItemChanges } from './read-item-changes.ts';
import { movedNotice, readMoveNotice } from './read-move-notice.ts';
import { readMoveTopics } from './read-move-topics.ts';

const itemNotice = z.object({
  // the ID of the change, which memory.undo takes
  noticeID: z.string(),
  actionID: z.string().nullable(),
  seq: z.int(),
  atMs: field.time(),
  actorID: z.string(),

  // the thread that made the change, or null for a change from outside any thread
  threadID: z.string().nullable(),
  itemID: field.id('memory.item'),
  shortID: z.string(),
  change: z.enum(['remembered', 'edited', 'retired', 'restored']),
  version: z.int(),
  text: z.string().nullable(),

  // when the fact ends, as the version says
  untilMs: field.time().nullable(),
  sources: z.array(shownSourceOutput),
  state: z.enum(['active', 'retired']),
  ...heldItemFields,

  // the name of the agent that a note about itself is about, when that isn't you
  about: z.string().exactOptional(),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

const noticesOutput = z.object({
  kind: z.literal('notices'),
  notices: z.array(z.union([itemNotice, movedNotice])),
});

type Notice = z.infer<typeof noticesOutput>['notices'][number];

// Lists, newest first, each change to memory that an actor other than the owner made, with the
// item's text at that version, the subjects it cites, and whether undo would still reverse it. A move
// of many items is one notice. A forgotten item leaves no notice.
export function buildNotices(
  parts: MemoryParts,
): Operation<MemoryScope, NoticesInput, z.infer<typeof noticesOutput>> {
  return {
    description:
      "Lists the changes to memory that an actor other than {{ owner.name }} made, newest first, each with the item's text at that version, its sources, the thread it came from, and whether undo would still reverse it.",
    input: noticesInput,
    output: noticesOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'List the memory notices', fields: [] }),
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const held = await readHeldMemory(tx, parts, { reach });

      let changes = tx.db.selectFrom('memory_changes').where('made_by', '=', 'assistant');

      if (input.threadID !== undefined) {
        changes = changes.where('thread_id', '=', input.threadID);
      }

      const rows = await changes
        .select((eb) => [
          'item_id',
          'move_id',
          'action_id',
          'thread_id',
          eb.fn.coalesce('move_id', 'change_id').as('notice_id'),
        ])
        .orderBy('seq', 'desc')
        .execute();

      // Reach is judged change by change before a move's changes become one notice, and the limit
      // counts only what is within reach. A move's first row is its newest change within reach.
      const notable = new Map<string, (typeof rows)[number]>();

      for (const row of rows) {
        if (held.has(row.item_id) && !notable.has(row.notice_id)) {
          notable.set(row.notice_id, row);
        }
      }

      const within = [...notable.values()].slice(0, input.limit ?? DEFAULT_NOTICE_LIMIT);

      const reads = await parts.items.readMany(
        tx,
        within.map((row) => ({ type: MEMORY_ITEM_TYPE, id: row.item_id })),
      );

      const moveIDs = within.flatMap((row) => (row.move_id === null ? [] : [row.move_id]));

      const labelRows = await readLabelRows(tx, parts, { reach });

      const topics = await readMoveTopics(
        tx,
        labelRows.map((row) => row.topic),
        moveIDs,
      );

      const notices: Notice[] = [];

      for (const [index, row] of within.entries()) {
        const notice =
          row.move_id === null
            ? await readItemNotice(tx, parts, tx.action, {
                changeID: row.notice_id,
                actionID: row.action_id,
                itemID: row.item_id,
                threadID: row.thread_id,
                current: reads[index],
                held: held.get(row.item_id),
              })
            : await readMoveNotice(tx, {
                moveID: row.move_id,
                threadID: row.thread_id,
                topics: topics.get(row.move_id) ?? null,
                held,
              });

        if (notice !== null) {
          notices.push(notice);
        }
      }

      return done({ kind: 'notices', notices } as const);
    },
  };
}

interface NoticeRow {
  readonly changeID: string;
  readonly actionID: string | null;
  readonly itemID: string;
  readonly threadID: string | null;
  readonly current: ItemRead<StoredBody> | undefined;
  readonly held: HeldItem | undefined;
}

async function readItemNotice(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  action: ActionOrigin,
  row: NoticeRow,
): Promise<Notice | null> {
  const subject = { type: MEMORY_ITEM_TYPE, id: row.itemID };

  const changes = await readItemChanges(tx, row.itemID);

  const change = changes.find((candidate) => candidate.change_id === row.changeID);

  if (row.current?.kind !== 'found' || change === undefined || row.held === undefined) {
    return null;
  }

  const atVersion = await parts.items.read(tx, subject, change.version);

  const body = atVersion.kind === 'found' ? atVersion.item.body : null;

  // Whom the shown words are about, which a later edit can change.
  const aboutName = body === null ? null : await readAboutName(tx, parts, body.subject, row.held);

  return {
    noticeID: row.changeID,
    actionID: row.actionID,
    seq: change.seq,
    atMs: change.at_ms,
    actorID: change.actor_id,
    threadID: row.threadID,
    itemID: toItemID(row.itemID),
    shortID: row.current.item.shortID,
    change: pickNoticeChange(change.kind),
    version: change.version,
    text: body?.text ?? null,
    untilMs: body?.untilMs ?? null,
    sources: body === null ? [] : [...(await readShownSources(tx, parts, body.sources, action))],
    state: row.current.item.state,
    agentID: row.held.agentID,
    isSystem: row.held.isSystem,
    ...(aboutName === null ? {} : { about: aboutName }),
    undo: pickUndoState(row.changeID, changes),
  };
}

function pickNoticeChange(kind: 'write' | 'edit' | 'retire' | 'restore' | 'flag'): MemoryChange {
  invariant(kind !== 'flag', 'a mark as system leaves no notice');

  return match(kind)
    .returnType<MemoryChange>()
    .with('write', () => 'remembered')
    .with('edit', () => 'edited')
    .with('retire', () => 'retired')
    .with('restore', () => 'restored')
    .exhaustive();
}
