import type { PlaceContext } from '@heynixie/policy/place';
import { collectPlacesList, placeKeyKinds, readPlaces, trustLevels } from '@heynixie/policy/place';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { trustLevelNote } from './trust-level-note';

const listArguments = z.object({
  trust: z.enum(trustLevels).optional(),
  kind: z.enum(placeKeyKinds).optional(),
  query: z.string().optional(),
  place: z.string().optional(),
  detail: z.boolean().optional(),
  limit: z.int().min(1).max(200).optional(),
  after: z.string().optional(),
});

// Declares read with no destination, as task.list does.
export function buildPlacesListTool(readContext: () => PlaceContext): ToolDefinition {
  return {
    name: 'place.list',
    description:
      'Lists the places nixie holds, oldest first, each with its ID, key, trust level and ' +
      'name, and total, the count of every match. Use it to see what nixie trusts, to check ' +
      'one place before you ask for more trust, or to find the ID that place.narrow takes. ' +
      'When nextAfter is present, more places are left.',
    input: {
      type: 'object',
      properties: {
        trust: {
          type: 'string',
          enum: [...trustLevels],
          description: `Only places at one level: ${trustLevelNote} Leave it out for every level.`,
        },
        kind: {
          type: 'string',
          enum: [...placeKeyKinds],
          description:
            'Only places of one kind: site, address, mail_domain, phone, handle, or raw for ' +
            'the exact text of a contact an older release marked. Leave it out for every kind.',
        },
        query: {
          type: 'string',
          description:
            'Only places whose key or name holds this, in any case, such as library. Leave it ' +
            'out for every place.',
        },
        place: {
          type: 'string',
          description:
            'A host, address, number or handle, such as forms.library.example.org, to show ' +
            'only the entry that covers it. Leave it out to list places.',
        },
        detail: {
          type: 'boolean',
          description:
            'true to add who added each place and when it was last used. Leave it out to skip ' +
            'them.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'The most places to return, from 1 to 200. Leave it out for 50.',
        },
        after: {
          type: 'string',
          description:
            "The page before's nextAfter, to read the page after it. Leave it out for the " +
            'first page.',
        },
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        total: { type: 'integer' },
        places: { type: 'array', items: { type: 'object' } },
        nextAfter: { type: 'string' },
      },
      required: ['total', 'places'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { total: 'owner_data', places: 'owner_data', nextAfter: 'owner_data' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = listArguments.parse(call.input);

      const stored = await readPlaces(readContext().log);

      const list = collectPlacesList(stored, input);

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
  };
}
