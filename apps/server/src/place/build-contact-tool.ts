import type { PlaceContext } from '@heynixie/policy/place';
import { writePlaceMarked } from '@heynixie/policy/place';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

// Declares policy_widen, so stage 4 always asks, and the call runs once it is approved. The write
// puts the snapshot that holds the new place in force.
export function buildContactTool(readContext: () => PlaceContext): ToolDefinition {
  return defineTool({
    name: 'contact.mark_known',
    description:
      'Asks {{ owner.name }} to mark an address, a number, a handle or a site as a known ' +
      'contact, and returns its place ID once they approve. A send to a known contact passes ' +
      'the limits on new destinations. Use it when {{ owner.name }} wants you to write to ' +
      "someone regularly, or a send was held because the destination wasn't known. It always " +
      "waits for {{ owner.name }}'s review, because it widens where you can send.",
    input: z.strictObject({
      destination: z
        .string()
        .describe(
          'The address, number, handle or site to mark, such as sam@example.org or +447700900123.',
        ),
      name: z
        .string()
        .exactOptional()
        .describe('What to call the contact, such as "Sam (plumber)". Leave it out for no name.'),
    }),
    output: z.strictObject({ place: z.string(), isNew: z.boolean() }),
    declaration: {
      effects: ['policy_widen'],
      destinations: [],
      amount: null,
      content: [],
      results: { place: 'owner_data', isNew: 'owner_data' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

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
  });
}
