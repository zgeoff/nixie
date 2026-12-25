import { z } from 'zod';
import { scene } from '../messages/screen-message.ts';

const text = z.string();

const heldData = z.object({
  shownID: text,
  url: text,
  status: z.int(),
  type: text,
  body: text,
  fetchedAt: text,
});

// What the page that draws a screen reads from its own document.
export const drawing = z.object({
  scene,
  theme: z.enum(['light', 'dark']),

  // what nixie fetched already for the pages of the scene
  data: z.array(heldData),
});

export type Drawing = z.infer<typeof drawing>;
