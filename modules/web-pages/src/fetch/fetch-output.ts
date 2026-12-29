import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { pageIDSchema } from '../pages/page-id-schema.ts';

const match = z.object({ part: z.int(), snippet: field.outsideText() });

const picture = z.object({
  fileID: field.file({ isShown: true }),
  width: z.int(),
  height: z.int(),
});

export const fetchOutput = z.object({
  url: field.outsideText().describe('Where the fetch ended.'),
  status: z.int(),
  contentType: field.outsideText().nullable(),
  pageID: pageIDSchema.nullable().describe('Null when the response has no page text.'),
  part: z.int().nullable(),
  parts: z.int(),
  text: field.outsideText().nullable(),
  isTruncated: z.boolean().describe('True when the response exceeded the size limit.'),
  isCached: z.boolean(),
  blocked: field
    .outsideText()
    .nullable()
    .describe('Which bot protection answered in place of the page.'),
  matches: z.array(match).exactOptional(),
  picture: picture.exactOptional(),
  file: field.file().exactOptional(),
});

export type FetchOutput = z.output<typeof fetchOutput>;
