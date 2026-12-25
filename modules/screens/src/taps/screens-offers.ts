import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { SCREEN_TYPE } from '../constants.ts';
import { changedMessage } from './changed-message.ts';

const changedMatch = z.strictObject({
  screenID: field
    .id(SCREEN_TYPE)
    .describe('One screen from screens_list. Any screen when left out.')
    .optional(),
  to: z
    .enum(['online', 'offline'])
    .describe('Which way it changes. Both when left out.')
    .optional(),
});

export const SCREENS_OFFERS = {
  changed: {
    description: 'A screen comes online or goes offline.',
    match: changedMatch,
    whileRunning: 'count',
    message: changedMessage,
  },
} as const;
