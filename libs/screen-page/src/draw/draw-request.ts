import { z } from 'zod';

const text = z.string();
const side = z.int().min(1).max(20_000);

const drawnFile = z.object({
  // its path on the origin with nothing in it coded, such as /index.html
  address: text,

  // where its bytes are, below the working folder
  file: text,
  mediaType: text,

  // the content security policy of a page in a frame, or null
  policy: text.nullable(),
});

// What nixie asks the program to draw. The size is in the pixels of the screen.
export const drawRequest = z.object({
  width: side,
  height: side,
  pixelRatio: z.number().positive().max(16),
  zone: text,
  files: z.array(drawnFile),
});

export type DrawRequest = z.infer<typeof drawRequest>;
