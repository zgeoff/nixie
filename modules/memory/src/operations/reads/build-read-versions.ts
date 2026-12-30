import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { heldItemFields, requireReach } from '@heynixie/versions';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE, READS_MEMORY } from '../../constants.ts';
import { readVersionsInput } from '../../inputs/read-versions-input.ts';
import type { ReadVersionsInput } from '../../inputs/read-versions-input.ts';
import { readAboutName } from '../../items/read-about-name.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

const readVersion = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),

  // null once the item is forgotten, or when its words can't be read
  text: z.string().nullable(),

  // how well the item matched by words when the turn was shown it, or null when no search by words
  // brought it
  score: z.number().nullable(),
  ...heldItemFields,

  // the name of the agent that a note about itself is about, when that isn't you
  about: z.string().exactOptional(),
});

const readVersionsOutput = z.object({ versions: z.array(readVersion) });

// The items that a turn was shown, each with its words as they were then and how well it matched. A
// name that nixie never knew is left out.
export function buildReadVersions(
  parts: MemoryParts,
): Operation<MemoryScope, ReadVersionsInput, z.infer<typeof readVersionsOutput>> {
  return {
    description: 'Reads the text of memory items at the versions given.',
    input: readVersionsInput,
    output: readVersionsOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Read earlier versions of memory items', fields: [] }),
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      const held = await readHeldMemory(tx, parts, {
        reach,
        itemIDs: input.versions.map((wanted) => wanted.itemID),
      });

      const rows = await tx.db
        .selectFrom('memory_item_items')
        .select(['item_id', 'short_id'])
        .where(
          'item_id',
          'in',
          input.versions.map((wanted) => wanted.itemID),
        )
        .execute();

      const shortIDs = new Map(rows.map((row) => [row.item_id, row.short_id]));

      const scores = await readScores(tx, input);

      const versions: z.infer<typeof readVersionsOutput>['versions'] = [];

      for (const wanted of input.versions) {
        const shortID = shortIDs.get(wanted.itemID);
        const owner = held.get(wanted.itemID);

        if (shortID !== undefined && owner !== undefined) {
          const subject = { type: MEMORY_ITEM_TYPE, id: wanted.itemID };

          const read = await parts.items.read(tx, subject, wanted.version);

          const aboutName =
            read.kind === 'found'
              ? await readAboutName(tx, parts, read.item.body.subject, owner)
              : null;

          versions.push({
            itemID: toItemID(wanted.itemID),
            shortID,
            version: wanted.version,
            text: read.kind === 'found' ? read.item.body.text : null,
            score: scores.get(formatScoreKey(wanted.itemID, wanted.version)) ?? null,
            agentID: owner.agentID,
            isSystem: owner.isSystem,
            ...(aboutName === null ? {} : { about: aboutName }),
          });
        }
      }

      return done({ versions });
    },
  };
}

// The score of each version when the thread was last shown it, up to the end of the turn.
async function readScores(
  tx: ReadTx<MemoryScope>,
  input: ReadVersionsInput,
): Promise<ReadonlyMap<string, number | null>> {
  const rows = await tx.db
    .selectFrom('memory_scores')
    .select(['item_id', 'words_version', 'score'])
    .where(
      'item_id',
      'in',
      input.versions.map((wanted) => wanted.itemID),
    )
    .where('thread_id', '=', input.threadID)
    .where('at_ms', '<=', input.untilMs)
    .orderBy('seq')
    .execute();

  // The last row of a version wins.
  return new Map(rows.map((row) => [formatScoreKey(row.item_id, row.words_version), row.score]));
}

function formatScoreKey(itemID: string, version: number): string {
  return `${itemID}@${String(version)}`;
}
