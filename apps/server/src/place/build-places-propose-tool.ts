import { readBlockedPlaces } from '@heynixie/definitions';
import type { PlaceContext } from '@heynixie/policy/place';
import {
  formatPlaceKey,
  parseProposedPlaces,
  pickPlaceLevel,
  readPlaces,
} from '@heynixie/policy/place';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const placesSchema = z
  .array(
    z.strictObject({
      place: z
        .string()
        .describe(
          'A host, address, + number or channel:id handle, such as library.example.org. ' +
            'Write *.library.example.org for a site and its subdomains, and @example.org for a mail domain.',
        ),
      trust: z
        .enum(['known', 'blocked'])
        .describe(
          'known marks the place for the keyword @known in the rules, and blocked denies ' +
            'every call to it.',
        ),
      why: z
        .string()
        .describe(
          'The reason, in a sentence for {{ owner.name }}, such as "The library renewals need it".',
        ),
    }),
  )
  .min(1)
  .max(20)
  .describe('From 1 to 20 places, each with its level, known or blocked, and reason.');

const inputSchema = z.strictObject({
  places: placesSchema,
});

const placesSchema2 = z.array(
  z.strictObject({
    place: z.string(),
    status: z.enum(['marked', 'not_marked']),
    place_id: z.string().exactOptional(),
    trust: z.string().exactOptional(),
  }),
);

const outputSchema = z.strictObject({
  places: placesSchema2,
});

// Declares policy_widen, so stage 4 always asks. The approval adds or changes each ticked place, and
// the call runs once it is approved, to report where each place stands.
export function buildPlacesProposeTool(readContext: () => PlaceContext): ToolDefinition {
  return defineTool({
    name: 'place.propose',
    description:
      'Asks {{ owner.name }} to mark up to 20 places, each a website, address, number or ' +
      'handle, as known or blocked, and returns which ones are now marked. Use it when work ' +
      'keeps needing a place that nixie has not marked yet. For one contact to send to, use ' +
      'contact.mark_known, and to allow a kind of action for a while, use ' +
      'rule.propose_mandate. {{ owner.nameAtSentenceStart }} may approve only some of the ' +
      'places. One place that cannot be marked refuses the whole list.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['policy_widen'],
      destinations: [],
      amount: null,
      content: [],
      results: { places: 'owner_data' },
    },
    execution: 'direct',
    clear: (input) => {
      const parsed = parseProposedPlaces(input);
      const message = parsed.status === 'refused' ? parsed.message : null;

      return Promise.resolve(message);
    },
    run: async (call) => {
      const parsed = parseProposedPlaces(call.input);

      if (parsed.status === 'refused') {
        return { status: 'error', message: parsed.message };
      }

      const context = readContext();

      const stored = await readPlaces(context.log);
      const blocked = await readBlockedPlaces(context.log.writer.db);

      const held = stored.filter((place) => !place.isRemoved);

      return {
        status: 'ok',
        result: {
          places: parsed.places.map((line) => {
            const text = formatPlaceKey(line.key);

            const entry = held.find(
              (place) => place.key.kind === line.key.kind && formatPlaceKey(place.key) === text,
            );

            const level = entry === undefined ? 'none' : pickPlaceLevel(entry, blocked);

            return entry !== undefined &&
              (level === line.trust || (line.trust === 'known' && level === 'self'))
              ? { place: text, status: 'marked', place_id: entry.shortID, trust: level }
              : { place: text, status: 'not_marked' };
          }),
        },
      };
    },
  });
}
