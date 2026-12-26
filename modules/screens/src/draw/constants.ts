import { field } from '@heynixie/kernel';
import { z } from 'zod';

const drawnError = z.object({
  // the region that reported it, or null for the widget as a whole
  region: z.string().nullable(),

  // when the page reported it, or when the preview found it
  atMs: field.time(),
  message: field.outsideText(),
});

export type DrawnError = z.input<typeof drawnError>;

// What a preview gives back. A picture is a file of its own.
export const previewOutput = z.object({
  picture: field.file().nullable(),

  // Why there is no picture, or null. It may repeat what a page threw.
  reason: field.outsideText().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  pixelRatio: z.number().nullable(),
  errors: z.array(drawnError),
});
