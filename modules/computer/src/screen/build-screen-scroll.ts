import { invalid } from '@heynixie/kernel';
import { z } from 'zod';
import { MAX_SCROLL_STEPS } from '../constants.ts';
import { buildScreenAct, describeScreen, nameTarget } from './build-screen-act.ts';
import type { ScreenPlan } from './run-screen-ask.ts';
import { SCREEN_NOTE, screenInput } from './screen-input.ts';

const DESCRIPTION =
  'Turns the mouse wheel over a point of the screen of your computer. Use it to scroll a window that the browser tools cannot reach. In a tab, use computer_browser_scroll.';

export function buildScreenScroll(plan: ScreenPlan) {
  return buildScreenAct(plan, {
    description: `${DESCRIPTION}${SCREEN_NOTE}`,
    input: z.strictObject({
      ...screenInput,
      by: z
        .int()
        .min(-MAX_SCROLL_STEPS)
        .max(MAX_SCROLL_STEPS)
        .describe('Steps of the wheel, from 1 to 50 down, or below zero to go up, such as -3.'),
    }),
    isLook: true,
    check: (input) => (input.by === 0 ? invalid('by', 'pass a number other than 0') : undefined),
    describe: (_input, target) => ({
      sentence: `Scroll ${nameTarget(target)} on the computer's screen`,
      fields: describeScreen(target, null),
    }),
    buildAsk: (input, expect) => ({
      kind: 'screen-scroll',
      x: input.x,
      y: input.y,
      by: input.by,
      expect,
    }),
  });
}
