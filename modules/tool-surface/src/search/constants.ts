import { DEFAULT_SEARCH_LIMIT } from '@heynixie/agent';
import { z } from 'zod';

const QUERY = z
  .string()
  .min(1)
  .describe(
    "What the tool must do, in a few words, such as 'send an email' or 'add a calendar event'.",
  );

const LIMIT = z.int().min(1).optional();

// For a list that a search adds to.
export const LOADING_SEARCH_INPUT = z.strictObject({
  query: QUERY,
  limit: LIMIT.describe(
    `The most tools to load, 1 or more. Leave it out to load up to ${String(DEFAULT_SEARCH_LIMIT)}.`,
  ),
});

// For a list that can't change.
export const FIXED_SEARCH_INPUT = z.strictObject({
  query: QUERY,
  limit: LIMIT.describe(
    `The most tools to return. Leave it out for up to ${String(DEFAULT_SEARCH_LIMIT)}.`,
  ),
});

export const LOADING_SEARCH_DESCRIPTION =
  'Finds deferred tools by what they do, and loads them so you can call them. Returns the ' +
  'names of the tools it loaded, best match first, and from then on you call each one as any ' +
  'other tool. Call it before you call any tool in the list of deferred tools at the start of ' +
  "the conversation, or a new tool that you hear of later and don't have yet, because a call of " +
  'a tool no search has loaded fails. A search that matches nothing loads nothing, so search ' +
  'again with other words.';

export const INVALID_SEARCH_TEXT = 'Give a query. Set limit to 1 or more, or leave it out.';
export const NO_MATCH_TEXT = 'No tool matches. Search again with other words.';
