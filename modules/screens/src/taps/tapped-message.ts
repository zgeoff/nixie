import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { INSTANCE_TYPE, SCREEN_TYPE } from '../constants.ts';

// What a page on a screen sent. Its name and its data are the page's own, and anybody in the room can
// tap, so neither reads as your word.
export const tappedMessage = threads.messages.type({
  value: z.object({
    screenID: field.id(SCREEN_TYPE),
    screen: field.outsideText(),
    region: z.string(),
    instanceID: field.id(INSTANCE_TYPE),
    instance: field.modelText(),
    revision: z.int(),
    name: field.outsideText(),
    data: field.outsideText().nullable(),
  }),
  formatWords: (tap) =>
    [
      `The page ${tap.instance} on the screen ${tap.screen}, in the region ${tap.region}, sent ${tap.name}.`,
      ...(tap.data === null ? [] : [`Its data: ${tap.data}`]),
    ].join('\n'),
});
