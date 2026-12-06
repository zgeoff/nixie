import type { NarrowRefusal, NarrowRequest, PlaceContext } from '@heynixie/policy/place';
import { writePlaceNarrowed } from '@heynixie/policy/place';
import { defineTool, trueOnly } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { trustLevelNote } from './trust-level-note';

const refusalSentences: Readonly<Record<NarrowRefusal, string>> = {
  not_found: 'no place has that ID; call place.list to see the IDs',
  not_lower: 'the place is already at that level or lower; narrow only lowers a level',
  blocked_remove: 'a blocked place cannot be removed, because that would make it free to read',
  self_entry: 'one of your own places cannot be narrowed',
  raises_destination:
    'the change would leave a place that the entry covers at a higher level than before, because another entry covers it',
};

// Declares policy_narrow, so a call applies at once. The notice record on the call's thread is what
// the conversation shows.
export function buildPlacesNarrowTool(readContext: () => PlaceContext): ToolDefinition {
  return defineTool({
    name: 'place.narrow',
    description:
      'Lowers the trust level of a place nixie holds, or removes the place, and returns its ' +
      'ID and new level. Use it when {{ owner.name }} wants less trust in a place, such as to ' +
      'block a site. To raise a level, use place.propose. It applies at once. It refuses a ' +
      "level that is not lower, one of {{ owner.name }}'s own places, and the removal of a " +
      'blocked place, which would leave it free to read.',
    input: z.strictObject({
      place: z
        .string()
        .describe('The ID of the place, as place.list shows it, such as q7k3m9p2xa.'),
      trust: z
        .enum(['blocked', 'known', 'read'])
        .exactOptional()
        .describe(`The new, lower level: ${trustLevelNote} Give trust or remove, never both.`),
      remove: trueOnly()
        .exactOptional()
        .describe(
          'true to remove the place, so it reads as a place nixie has no entry for. Give ' +
            'trust or remove, never both.',
        ),
    }),
    output: z.strictObject({
      place: z.string(),
      trust: z.string().exactOptional(),
      removed: z.boolean().exactOptional(),
    }),
    declaration: {
      effects: ['policy_narrow'],
      destinations: [],
      amount: null,
      content: [],
      results: { place: 'owner_data', trust: 'owner_data', removed: 'owner_data' },
    },
    execution: 'direct',
    run: async (call, toolContext) => {
      const input = call.input;

      if ((input.trust === undefined) === (input.remove === undefined)) {
        return { status: 'error', message: 'pass either trust or remove: true, not both' };
      }

      const request: NarrowRequest =
        input.trust === undefined ? { kind: 'remove' } : { kind: 'lower', trust: input.trust };

      const narrowed = await writePlaceNarrowed(readContext(), input.place, request, {
        callID: call.callID,
        thread: toolContext.run.thread,
      });

      return match(narrowed)
        .with({ status: 'refused' }, (refused) => ({
          status: 'error' as const,
          message: refusalSentences[refused.reason],
        }))
        .with({ status: 'removed' }, (removed) => ({
          status: 'ok' as const,
          result: { place: removed.shortID, removed: true },
        }))
        .with({ status: 'lowered' }, (lowered) => ({
          status: 'ok' as const,
          result: { place: lowered.shortID, trust: lowered.trust },
        }))
        .exhaustive();
    },
  });
}
