import { field } from '@heynixie/kernel';
import { z } from 'zod';

// What a page act answers. The words come in parts, and a control's name in them, such as E4, is
// what a click or a fill takes.
export const pageView = z.object({
  viewID: field.id('computer.view'),
  tabID: z.string(),

  // left out for a scroll, which answers with its picture alone
  address: field.outsideText().optional(),
  title: field.outsideText().optional(),
  text: field.outsideText().optional(),
  part: z.int().optional(),
  parts: z.int().optional(),

  // the HTTP status that the page came with, when the browser told it
  status: z.int().optional(),

  // only for the first result on a disk that held nothing
  isNewDisk: z.literal(true).optional(),

  // why the site's bot protection answered in place of the page
  blocked: z.string().optional(),

  // what to do about a check for a person on the page
  challenge: z.string().optional(),

  // why the words of a frame and the picture are missing
  leftOut: z.string().optional(),

  // for a scroll, whether it reached the end
  isAtEnd: z.boolean().optional(),
  picture: field.file({ types: ['image/jpeg', 'image/png'], isShown: true }).optional(),

  // where a download is, under the desktop's folder, and its size
  savedTo: field.outsideText().optional(),
  bytes: z.int().optional(),
});

export type PageView = z.infer<typeof pageView>;
