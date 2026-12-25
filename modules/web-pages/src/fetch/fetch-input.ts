import { z } from 'zod';
import { pageIDSchema } from '../pages/page-id-schema.ts';

const fields = z.strictObject({
  url: z
    .string()
    .exactOptional()
    .describe(
      'The http or https URL of the page, such as https://example.org/guide. An http URL is tried over https first. Pass one of url, linkID and pageID.',
    ),
  linkID: z
    .string()
    .exactOptional()
    .describe(
      'The ID of a link that a page or a search hit showed you earlier, such as L12, to fetch the page it goes to.',
    ),
  pageID: pageIDSchema
    .exactOptional()
    .describe(
      'The ID of a page you fetched, to read its stored copy with no new fetch. Pass part or find with it.',
    ),
  fresh: z
    .boolean()
    .exactOptional()
    .describe(
      'true fetches the page again in place of the stored copy. Pass it only with url or linkID. Leave it out to take a copy from the last few minutes.',
    ),
  part: z
    .int()
    .min(1)
    .exactOptional()
    .describe(
      'The part to read, from 1, such as 3. Leave it out for part 1 of a url or linkID. Pass part or find, not both.',
    ),
  find: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to look for, in any case, such as "rate limit". The result holds the part of its first match, with up to 10 matches and the text around each. Pass part or find, not both.',
    ),
});

// The schema of an object with one of three keys gives a model no field to fill, so the mix is checked
// here.
export const fetchInput = fields.superRefine((input, ctx) => {
  const targets = [input.url, input.linkID, input.pageID].filter((target) => target !== undefined);

  if (targets.length !== 1) {
    ctx.addIssue({ code: 'custom', message: 'pass one of url, linkID and pageID' });
  }

  if (input.part !== undefined && input.find !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['find'], message: 'pass part or find, not both' });
  }

  if (input.pageID !== undefined && input.fresh !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['fresh'],
      message: 'pass fresh with url or linkID, because a page ID never fetches',
    });
  }

  if (input.pageID !== undefined && input.part === undefined && input.find === undefined) {
    ctx.addIssue({ code: 'custom', path: ['pageID'], message: 'pass part or find with it' });
  }
});

export type FetchInput = z.output<typeof fetchInput>;
