import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { buildMomentCaller } from '../build-moment-caller';
import { renderMomentRefusal } from '../render-moment-refusal';
import type { MomentStore } from '../store/build-moment-store';
import { momentInputSchema } from './moment-input-schema';

const retireArguments = z.object({
  momentID: z.string(),
  version: z.int(),
  restore: z.boolean().optional(),
});

export function buildMomentRetireTool(moments: Pick<MomentStore, 'retire'>): ToolDefinition {
  return {
    name: 'moment.retire',
    description:
      'Retires a moment that no longer matters, so moment.find and memory.recall leave it ' +
      'out, and returns its new version and state. Use it for a moment whose decision no ' +
      'longer holds. A retired moment keeps its stretch and its text, and moment.read still ' +
      "opens it. Only {{ owner.name }} can delete a moment, from nixie's app.",
    input: {
      type: 'object',
      properties: {
        momentID: momentInputSchema.momentID,
        version: momentInputSchema.version,
        restore: {
          type: 'boolean',
          description:
            'true brings a retired moment back. Leave it out to retire. Retiring a retired ' +
            'moment, or restoring an active one, is refused.',
        },
      },
      required: ['momentID', 'version'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        momentID: { type: 'string' },
        version: { type: 'integer' },
        state: { type: 'string', enum: ['active', 'retired'] },
      },
      required: ['momentID', 'version', 'state'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { momentID: 'owner_data', version: 'owner_data', state: 'owner_data' },
    },
    execution: 'direct',

    run: async (call, context) => {
      const input = retireArguments.parse(call.input);
      const isRetired = input.restore !== true;

      const retired = await moments.retire({
        caller: buildMomentCaller(context),
        target: { momentID: input.momentID, version: input.version },
        isRetired,
      });

      if (retired.status === 'refused') {
        return { status: 'error', message: renderMomentRefusal(retired.reason) };
      }

      const state = isRetired ? 'retired' : 'active';

      return {
        status: 'ok',
        result: { momentID: retired.shortID, version: retired.version, state },
        record: { momentID: retired.shortID, version: retired.version, state },
        ...buildHiddenUUIDs([[retired.shortID, retired.momentID]]),
      };
    },
  };
}
