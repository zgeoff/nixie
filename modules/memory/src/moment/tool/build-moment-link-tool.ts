import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ItemIDStore } from '../../types';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { readItemIDs } from '../../utils/item/read-item-ids';
import { buildMomentCaller } from '../build-moment-caller';
import { renderMomentRefusal } from '../render-moment-refusal';
import type { MomentStore } from '../store/build-moment-store';
import { momentInputSchema } from './moment-input-schema';

const linkArguments = z.object({
  momentID: z.string(),
  version: z.int(),
  itemID: z.string(),
  remove: z.boolean().optional(),
});

export function buildMomentLinkTool(
  moments: Pick<MomentStore, 'link'>,
  items: ItemIDStore,
): ToolDefinition {
  return {
    name: 'moment.link',
    description:
      'Links a memory item to the moment that explains it, so memory.recall shows the moment ' +
      'beside the item, and returns the new version. Use it when a fact was set in a moment ' +
      'you kept, as a "because" from the fact to the conversation. To link a note to a ' +
      'moment, use notebook.link.',
    input: {
      type: 'object',
      properties: {
        momentID: momentInputSchema.momentID,
        version: momentInputSchema.version,
        itemID: {
          type: 'string',
          description:
            'The ID of an active or retired memory item, as memory.recall shows it, such as ' +
            'p8d2w6r4ne.',
        },
        remove: {
          type: 'boolean',
          description: 'true removes the link. Leave it out to add it.',
        },
      },
      required: ['momentID', 'version', 'itemID'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { momentID: { type: 'string' }, version: { type: 'integer' } },
      required: ['momentID', 'version'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { momentID: 'owner_data', version: 'owner_data' },
    },
    execution: 'direct',

    run: async (call, context) => {
      const input = linkArguments.parse(call.input);

      const [itemID = input.itemID] = await readItemIDs(items, [input.itemID]);

      const linked = await moments.link({
        caller: buildMomentCaller(context),
        target: { momentID: input.momentID, version: input.version },
        itemID,
        isLinked: input.remove !== true,
      });

      if (linked.status === 'refused') {
        return { status: 'error', message: renderMomentRefusal(linked.reason) };
      }

      const shortIDs = await items.readShortIDs([itemID]);

      const itemShortID = shortIDs.get(itemID) ?? itemID;

      return {
        status: 'ok',
        result: { momentID: linked.shortID, version: linked.version },
        record: { momentID: linked.shortID, version: linked.version, itemID: itemShortID },
        ...buildHiddenUUIDs([
          [linked.shortID, linked.momentID],
          [itemShortID, itemID],
        ]),
      };
    },
  };
}
