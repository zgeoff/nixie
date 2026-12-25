import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { SCREEN_TYPE } from '../constants.ts';

export const changedMessage = threads.messages.type({
  value: z.object({
    screenID: field.id(SCREEN_TYPE),
    screen: field.outsideText(),
    isOnline: z.boolean(),
  }),
  formatWords: (change) =>
    `The screen ${change.screen} ${change.isOnline ? 'is online' : 'went offline'}.`,
});
