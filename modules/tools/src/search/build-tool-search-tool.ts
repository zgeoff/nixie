import { z } from 'zod';
import { defineTool } from '../define/define-tool';
import type { ToolDefinition } from '../types';
import { defaultSearchLimit, maxSearchLimit, toolSearchName } from './constants';
import { pickSearchMatches } from './pick-search-matches';

const toolSearchInput = z.strictObject({
  query: z
    .string()
    .min(1)
    .describe(
      "What the tool must do, in a few words, such as 'send an email' or 'add a calendar event'.",
    ),
  limit: z
    .int()
    .min(1)
    .max(maxSearchLimit)
    .optional()
    .describe(
      `The most tools to load, from 1 to ${String(maxSearchLimit)}. Leave it out to load up to ${String(defaultSearchLimit)}.`,
    ),
});

const toolSearchOutput = z.strictObject({ tools: z.array(z.string()) });

// The loop step lists the transcript's deferred tools on the call's run, and the result's names
// become the loads of its result message.
export function buildToolSearchTool(): ToolDefinition {
  return defineTool({
    name: toolSearchName,
    loaded: true,
    description:
      'Finds deferred tools by what they do, and loads them so you can call them. Returns the ' +
      'names of the tools it loaded, best match first, and from then on you call each one as any ' +
      'other tool. Call it before you call any tool in the list of deferred tools at the end of ' +
      'the first message, because a call of a tool no search has loaded fails. A search that ' +
      'matches nothing loads nothing, so search again with other words.',
    input: toolSearchInput,
    output: toolSearchOutput,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { tools: 'owner_data' },
    },
    execution: 'direct',
    run: (call, context) =>
      Promise.resolve({
        status: 'ok',
        result: {
          tools: pickSearchMatches(
            call.input.query,
            context.run.searchableTools ?? [],
            call.input.limit ?? defaultSearchLimit,
          ),
        },
      }),
  });
}
