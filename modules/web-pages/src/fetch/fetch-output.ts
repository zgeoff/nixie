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
  pageID: pageIDSchema
    .nullable()
    .describe('Null for a picture, or a file with no text such as a PDF.'),
  part: z.int().nullable(),
  parts: z.int(),
  text: field.outsideText().nullable(),
  isTruncated: z.boolean().describe('The page passed the size limit, so no part holds its end.'),
  isCached: z.boolean(),
  blocked: field
    .outsideText()
    .nullable()
    .describe('Which bot protection answered in place of the page.'),
  matches: z.array(match).exactOptional(),
  picture: picture.exactOptional(),
});

export type FetchOutput = z.output<typeof fetchOutput>;
