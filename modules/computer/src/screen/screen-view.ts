import { field } from '@heynixie/kernel';
import { z } from 'zod';

// What an act on the whole screen answers.
export const screenView = z.object({
  viewID: field.id('computer.view'),

  // the window in front
  front: z.object({
    window: z.enum(['browser', 'terminal', 'other']),
    tabID: z.string().optional(),
    address: field.outsideText().optional(),
    title: field.outsideText().optional(),
  }),

  // whether somebody has the live view open
  isWatched: z.boolean(),
  picture: field.file({ types: ['image/jpeg', 'image/png'], isShown: true }).optional(),
});

export type ScreenView = z.infer<typeof screenView>;
