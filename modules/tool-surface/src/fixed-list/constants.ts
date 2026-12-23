import { z } from 'zod';

export const TOOL_SEARCH_NAME = 'tool_search';
export const TOOL_CALL_NAME = 'tool_call';
export const DEFAULT_SEARCH_LIMIT = 5;

export const TOOL_SEARCH_DESCRIPTION =
  'Finds tools by what they do, and returns the name and the input of each, best match first. ' +
  "Use it when no tool you have fits, before you say that you can't do something. To use a tool " +
  'it finds, call tool_call. When nothing matches, search again with other words.';

export const TOOL_CALL_DESCRIPTION =
  'Uses a tool that tool_search found, and returns what that tool returns. Use tool_search first ' +
  'to learn its name and its input. Call a tool you already have by its own name.';

export const TOOL_SEARCH_INPUT = z.strictObject({
  query: z
    .string()
    .min(1)
    .describe(
      "What the tool must do, in a few words, such as 'send an email' or 'add a calendar event'.",
    ),
  limit: z
    .int()
    .min(1)
    .optional()
    .describe(`The most tools to return. Leave it out for up to ${String(DEFAULT_SEARCH_LIMIT)}.`),
});

export const TOOL_CALL_INPUT = z.strictObject({
  name: z.string().min(1).describe('The name of the tool, as tool_search gave it.'),
  input: z
    .looseObject({})
    .optional()
    .describe('The input for that tool. Leave it out when its input is empty.'),
});
