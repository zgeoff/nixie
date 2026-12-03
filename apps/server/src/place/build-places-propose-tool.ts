import type { PlaceContext } from '@heynixie/policy/place';
import { formatPlaceKey, parseProposedPlaces, rankTrust, readPlaces } from '@heynixie/policy/place';
import type { ToolDefinition } from '@heynixie/tools/definition';

// Declares policy_widen, so stage 4 always asks. The approval adds or raises each ticked place, and
// the call runs once it is approved, to report where each place stands.
export function buildPlacesProposeTool(readContext: () => PlaceContext): ToolDefinition {
  return {
    name: 'place.propose',
    description:
      'Asks {{ owner.name }} to trust up to 20 places, each a website, address, number or ' +
      'handle, at a level, and returns which ones are now trusted. Use it when work keeps ' +
      'needing a place that nixie does not trust yet. For one contact to send to, use ' +
      'contact.mark_known, and to allow a kind of action for a while, use ' +
      "rule.propose_mandate. It always waits for {{ owner.name }}'s review, and " +
      '{{ owner.name }} may approve only some of the places. One place that cannot be ' +
      'trusted refuses the whole list.',
    input: {
      type: 'object',
      properties: {
        places: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          description: 'From 1 to 20 places, each with its level and reason.',
          items: {
            type: 'object',
            properties: {
              place: {
                type: 'string',
                description:
                  'A host, address, + number or channel:id handle, such as library.example.org. ' +
                  'Write *.library.example.org for a site and its subdomains, and @example.org ' +
                  'for a mail domain.',
              },
              trust: {
                type: 'string',
                enum: ['read', 'act'],
                description:
                  'read allows calls that only read or fetch, and act allows any call but a ' +
                  'purchase and records each one. A mail domain takes only read.',
              },
              why: {
                type: 'string',
                description:
                  'The reason, in a sentence for {{ owner.name }}, such as "The library ' +
                  'renewals need it".',
              },
            },
            required: ['place', 'trust', 'why'],
            additionalProperties: false,
          },
        },
      },
      required: ['places'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        places: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              place: { type: 'string' },
              status: { type: 'string', enum: ['trusted', 'not_trusted'] },
              place_id: { type: 'string' },
              trust: { type: 'string' },
            },
            required: ['place', 'status'],
            additionalProperties: false,
          },
        },
      },
      required: ['places'],
      additionalProperties: false,
    },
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

      const stored = await readPlaces(readContext().log);

      const held = stored.filter((place) => !place.isRemoved);

      return {
        status: 'ok',
        result: {
          places: parsed.places.map((line) => {
            const text = formatPlaceKey(line.key);

            const entry = held.find(
              (place) => place.key.kind === line.key.kind && formatPlaceKey(place.key) === text,
            );

            return entry !== undefined && rankTrust(entry.trust) >= rankTrust(line.trust)
              ? { place: text, status: 'trusted', place_id: entry.shortID, trust: entry.trust }
              : { place: text, status: 'not_trusted' };
          }),
        },
      };
    },
  };
}
