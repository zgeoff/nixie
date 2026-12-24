import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, SCREEN_TYPE } from '../constants.ts';
import { changedMessage } from './changed-message.ts';
import { tappedMessage } from './tapped-message.ts';

const screenID = field
  .id(SCREEN_TYPE)
  .describe('One screen from screens_list. Any screen when left out.')
  .optional();

const tappedMatch = z.strictObject({
  screenID,
  instanceID: field
    .id(INSTANCE_TYPE)
    .describe('One instance from screens_list_widgets. Any when left out.')
    .optional(),
  name: z
    .string()
    .max(64)
    .describe('The name of the event that the page sends, such as refresh. Any when left out.')
    .optional(),
});

const changedMatch = z.strictObject({
  screenID,
  to: z
    .enum(['online', 'offline'])
    .describe('Which way it changes. Both when left out.')
    .optional(),
});

export const SCREENS_OFFERS = {
  tapped: {
    description: 'Somebody taps a widget on a screen, and its page sends an event.',
    match: tappedMatch,
    whileRunning: 'count',
    message: tappedMessage,
  },
  changed: {
    description: 'A screen comes online or goes offline.',
    match: changedMatch,
    whileRunning: 'count',
    message: changedMessage,
  },
} as const;
