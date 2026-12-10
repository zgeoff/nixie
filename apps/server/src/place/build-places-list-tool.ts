import { readPlaceRuleLists } from '@heynixie/definitions';
import type { PlaceContext } from '@heynixie/policy/place';
import { collectPlacesList, placeKeyKinds, placeLevels, readPlaces } from '@heynixie/policy/place';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { trustLevelNote } from './trust-level-note';

const outputSchema = z.strictObject({
  total: wholeNumber(),
  places: z.array(z.looseObject({})),
  nextAfter: z.string().exactOptional(),
});

// Declares read with no destination, as task.list does.
export function buildPlacesListTool(readContext: () => PlaceContext): ToolDefinition {
  return defineTool({
    name: 'place.list',
    description:
      'Lists the places nixie holds, oldest first, each with its ID, key, trust level and ' +
      'name, and total, the count of every match. Use it to see what nixie trusts, to check ' +
      'one place before you ask for more trust, or to find the ID that place.narrow takes. ' +
      'When nextAfter is present, more places are left.',
    input: z.strictObject({
      trust: z
        .enum([...placeLevels, 'none'])
        .exactOptional()
        .describe(`Only places at one level: ${trustLevelNote} Leave it out for every level.`),
      kind: z
        .enum([...placeKeyKinds])
        .exactOptional()
        .describe(
          'Only places of one kind: site, address, mail_domain, phone, handle, or raw for ' +
            'the exact text of a contact an older release marked. Leave it out for every kind.',
        ),
      query: z
        .string()
        .exactOptional()
        .describe(
          'Only places whose key or name holds this, in any case, such as library. Leave it ' +
            'out for every place.',
        ),
      place: z
        .string()
        .exactOptional()
        .describe(
          'A host, address, number or handle, such as forms.library.example.org, to show ' +
            'only the entry that covers it. Leave it out to list places.',
        ),
      detail: z
        .boolean()
        .exactOptional()
        .describe(
          'true to add who added each place and when it was last used. Leave it out to skip them.',
        ),
      limit: wholeNumber()
        .min(1)
        .max(200)
        .exactOptional()
        .describe('The most places to return, from 1 to 200. Leave it out for 50.'),
      after: z
        .string()
        .exactOptional()
        .describe(
          "The page before's nextAfter, to read the page after it. Leave it out for the first page.",
        ),
    }),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { total: 'owner_data', places: 'owner_data', nextAfter: 'owner_data' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const context = readContext();

      const stored = await readPlaces(context.log);
      const lists = await readPlaceRuleLists(context.log.writer.db);

      const list = collectPlacesList(stored, input, lists);

      if (list.status === 'unknown_after') {
        return {
          status: 'error',
          message:
            'that after is not a place ID this list gave; call place.list again with no after',
        };
      }

      return {
        status: 'ok',
        result: {
          total: list.total,
          places: list.places.map((place) => ({ ...place })),
          ...(list.nextAfter === null ? {} : { nextAfter: list.nextAfter }),
        },
      };
    },
  });
}
