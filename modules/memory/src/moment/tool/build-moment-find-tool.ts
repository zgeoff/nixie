import type { JSONObject } from '@heynixie/log/records';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildHiddenUUIDs } from '../../utils/build-hidden-uuids';
import { makeInputRecorder } from '../../utils/make-input-recorder';
import { parseUTCTime } from '../../utils/time/parse-utc-time';
import { utcTimePattern } from '../../utils/time/utc-time-pattern';
import type { MomentMatch } from '../read-moment-matches';
import type { MomentStore } from '../store/build-moment-store';

const defaultLimit = 10;

const momentsSchema = z.array(
  z.looseObject({
    momentID: z.string(),
    version: wholeNumber(),
    title: z.string().nullable(),
    keptAt: z.string(),
    state: z.enum(['active', 'retired']),
  }),
);

const outputSchema = z.strictObject({
  moments: momentsSchema,
  next: z.string().nullable(),
});

export function buildMomentFindTool(moments: Pick<MomentStore, 'readMatches'>): ToolDefinition {
  const inputSchema = z.strictObject({
    query: z
      .string()
      .min(1)
      .max(200)
      .exactOptional()
      .describe(
        'What to look for, in words or in your own description, such as "trip budget". ' +
          'Leave it out to list moments newest first.',
      ),
    from: z
      .string()
      .regex(new RegExp(utcTimePattern, 'u'))
      .exactOptional()
      .describe(
        'The UTC date or time to list moments kept from, such as 2026-10-12. Leave it out ' +
          'to list from the first.',
      ),
    to: z
      .string()
      .regex(new RegExp(utcTimePattern, 'u'))
      .exactOptional()
      .describe(
        'The UTC date or time to list moments kept before, such as 2026-10-13. Leave it out for no end.',
      ),
    includeRetired: z
      .boolean()
      .exactOptional()
      .describe('true lists retired moments too. Leave it out to leave them out.'),
    before: z
      .string()
      .regex(/^[0-9]{1,15}$/u)
      .exactOptional()
      .describe(
        "The page before's next value, to list the moments older than it. It works " +
          'without a query only. Leave it out for the newest page.',
      ),
    limit: wholeNumber()
      .min(1)
      .max(25)
      .exactOptional()
      .describe(
        `The most moments to return, from 1 to 25. Leave it out for ${String(defaultLimit)}.`,
      ),
  });

  return defineTool({
    name: 'moment.find',
    description:
      'Finds kept moments, and returns each with its momentID, version, title, state and ' +
      'when it was kept. Use it to find the conversation where a rule was set or a case ' +
      'decided, then read it whole with moment.read. With a query, it ranks moments by the ' +
      'words and meaning of their title, note and reflections, and returns one page only, so ' +
      'raise limit or narrow by from and to for more. Without one, it lists moments newest ' +
      'first, a page at a time.',
    input: inputSchema,
    output: outputSchema,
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
      const input = call.input;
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
  });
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
