import type { ToolSpec } from '@heynixie/agent';

export const TOOL_SEARCH_NAME = 'tool_search';
export const DEFAULT_SEARCH_LIMIT = 5;

// The surface's own tool, which is no operation: it only changes what the model was told of.
export const TOOL_SEARCH_SPEC: ToolSpec = {
  name: TOOL_SEARCH_NAME,
  description:
    'Finds deferred tools by what they do, and loads them so you can call them. Returns the ' +
    'names of the tools it loaded, best match first, and from then on you call each one as any ' +
    'other tool. Call it before you call any tool in the list of deferred tools at the end of ' +
    'the first message, because a call of a tool no search has loaded fails. A search that ' +
    'matches nothing loads nothing, so search again with other words.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        minLength: 1,
        description:
          "What the tool must do, in a few words, such as 'send an email' or 'add a calendar event'.",
      },
      limit: {
        type: 'integer',
        minimum: 1,
        description: `The most tools to load, 1 or more. Leave it out to load up to ${String(DEFAULT_SEARCH_LIMIT)}.`,
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
};
