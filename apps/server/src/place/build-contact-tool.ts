import type { PlaceContext } from '@heynixie/policy/place';
import { writePlaceMarked } from '@heynixie/policy/place';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

const markArguments = z.object({ destination: z.string(), name: z.string().optional() });

// Declares policy_widen, so stage 4 always asks, and the call runs once it is approved. The write
// puts the snapshot that holds the new place in force.
export function buildContactTool(readContext: () => PlaceContext): ToolDefinition {
  return {
    name: 'contacts.mark_known',
    description:
      'Proposes a destination as a known contact, so a later send to it passes the destination ' +
      'limits. The destination is an address, a number, a handle or a site.',
    input: {
      type: 'object',
      properties: {
        destination: { type: 'string', description: 'the address, number or handle to mark' },
        name: { type: 'string', description: 'what to call the contact' },
      },
      required: ['destination'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { place: { type: 'string' }, isNew: { type: 'boolean' } },
      required: ['place', 'isNew'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['policy_widen'],
      destinations: [],
      amount: null,
      content: [],
      results: { place: 'owner_data', isNew: 'owner_data' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = markArguments.parse(call.input);

      const marked = await writePlaceMarked(readContext(), {
        destination: input.destination,
        name: input.name ?? null,
        addedBy: 'proposal',
      });

      if (marked.status === 'refused') {
        return {
          status: 'error',
          message:
            marked.fault === 'unreadable'
              ? 'that destination is no address, number, handle or site, so nixie cannot hold it as a place'
              : `nixie cannot hold that destination as a place (${marked.fault})`,
        };
      }

      return { status: 'ok', result: { place: marked.shortID, isNew: marked.isNew } };
    },
  };
}
