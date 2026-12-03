import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { makeInputRecorder } from '../../utils/make-input-recorder';
import { parseUTCTime } from '../../utils/time/parse-utc-time';
import { utcTimePattern } from '../../utils/time/utc-time-pattern';
import type { MomentMatch } from '../read-moment-matches';
import type { MomentStore } from '../store/build-moment-store';

const findArguments = z.object({
  query: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  includeRetired: z.boolean().optional(),
  before: z.string().optional(),
  limit: z.int().optional(),
});

const defaultLimit = 10;

export function buildMomentFindTool(moments: Pick<MomentStore, 'readMatches'>): ToolDefinition {
  return {
    name: 'moment.find',
    description:
      'Finds kept moments, and returns each with its momentID, version, title, state and ' +
      'when it was kept. Use it to find the conversation where a rule was set or a case ' +
      'decided, then read it whole with moment.read. With a query, it ranks moments by the ' +
      'words and meaning of their title, note and reflections, and returns one page only, so ' +
      'raise limit or narrow by from and to for more. Without one, it lists moments newest ' +
      'first, a page at a time.',
    input: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description:
            'What to look for, in words or in your own description, such as "trip budget". ' +
            'Leave it out to list moments newest first.',
        },
        from: {
          type: 'string',
          pattern: utcTimePattern,
          description:
            'The UTC date or time to list moments kept from, such as 2026-10-12. Leave it out ' +
            'to list from the first.',
        },
        to: {
          type: 'string',
          pattern: utcTimePattern,
          description:
            'The UTC date or time to list moments kept before, such as 2026-10-13. Leave it ' +
            'out for no end.',
        },
        includeRetired: {
          type: 'boolean',
          description: 'true lists retired moments too. Leave it out to leave them out.',
        },
        before: {
          type: 'string',
          pattern: '^[0-9]{1,15}$',
          description:
            "The page before's next value, to list the moments older than it. It works " +
            'without a query only. Leave it out for the newest page.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 25,
          description: `The most moments to return, from 1 to 25. Leave it out for ${String(defaultLimit)}.`,
        },
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        moments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              momentID: { type: 'string' },
              version: { type: 'integer' },
              title: { type: ['string', 'null'] },
              keptAt: { type: 'string' },
              state: { type: 'string', enum: ['active', 'retired'] },
            },
            required: ['momentID', 'version', 'title', 'keptAt', 'state'],
          },
        },
        next: { type: ['string', 'null'] },
      },
      required: ['moments', 'next'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: ['query'],
      results: { moments: 'untrusted', next: 'owner_data' },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['query']),
    run: async (call) => {
      const input = findArguments.parse(call.input);
      const from = parseUTCTime(input.from);
      const to = parseUTCTime(input.to);

      if (Number.isNaN(from) || Number.isNaN(to)) {
        return { status: 'error', message: 'from and to must be real UTC dates or times' };
      }

      const page = await moments.readMatches({
        query: input.query ?? '',
        from,
        to,
        includeRetired: input.includeRetired === true,
        before: input.before === undefined ? null : Number(input.before),
        limit: input.limit ?? defaultLimit,
      });

      const next = page.next === null ? null : String(page.next);

      return {
        status: 'ok',
        result: { moments: page.matches.map((match) => toMatchJSON(match)), next },
        record: {
          moments: page.matches.map((match) => ({
            momentID: match.row.short_id,
            version: match.row.version,
          })),
          next,
        },
        ...buildHiddenUUIDs(
          page.matches.map((match) => [match.row.short_id, match.row.moment_id] as const),
        ),
      };
    },
  };
}

function toMatchJSON(match: MomentMatch): JSONObject {
  return {
    momentID: match.row.short_id,
    version: match.row.version,
    title: match.title,
    keptAt: new Date(match.row.kept_at).toISOString(),
    state: match.row.state,
  };
}
