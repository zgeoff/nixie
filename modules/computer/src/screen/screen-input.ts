import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@heynixie/computer-wire';
import { field } from '@heynixie/kernel';
import { z } from 'zod';

// The fields that the acts on the whole screen take.
export const screenInput = {
  viewID: field
    .id('computer.view')
    .describe('The view of the screen that you decided on, from computer_screenshot.'),
  x: z
    .int()
    .min(0)
    .max(SCREEN_WIDTH - 1)
    .describe('The column of the point, from 0 to 1279, such as 640.'),
  y: z
    .int()
    .min(0)
    .max(SCREEN_HEIGHT - 1)
    .describe('The row of the point, from 0 to 799, such as 400.'),
};

export const SCREEN_NOTE =
  ' For a web page, use the browser tools first, such as computer_browser_click. It answers with a new view of the screen, and isWatched says whether {{ owner.name }} has the live view open.';

export const SCREEN_ACT_NOTE =
  ' Another window or page in front refuses it. In the terminal it is refused too, so use computer_run there, and in the address bar use computer_browser_open.';
