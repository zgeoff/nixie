import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@heynixie/computer-wire';
import { z } from 'zod';
import { refuseStop } from '../act/refuse-stop.ts';
import { buildScreenAct, describeScreen, nameTarget } from './build-screen-act.ts';
import type { ScreenPlan } from './run-screen-ask.ts';
import { SCREEN_ACT_NOTE, SCREEN_NOTE, screenInput } from './screen-input.ts';

const DESCRIPTION =
  'Clicks a point of the screen of your computer. Use it for what the browser tools cannot reach, after computer_screenshot shows where to click.';

export function buildScreenClick(plan: ScreenPlan) {
  return buildScreenAct(plan, {
    description: `${DESCRIPTION}${SCREEN_NOTE}${SCREEN_ACT_NOTE}`,
    input: z.strictObject({
      ...screenInput,
      button: z
        .enum(['left', 'right'])
        .optional()
        .describe('The mouse button. left when left out.'),
    }),
    pins: { viewID: 'any', x: 'any', y: 'any', button: 'any' },
    isLook: false,
    check: (input, front) =>
      front.kind === 'browser' && typeof front.pageTop === 'number' && input.y < front.pageTop
        ? refuseStop('address-bar')
        : undefined,
    describe: (input, target) => {
      const click = input.button === 'right' ? 'Right-click' : 'Click';

      return {
        sentence: `${click} a point on ${nameTarget(target)}`,
        fields: describeScreen(target, { x: input.x / SCREEN_WIDTH, y: input.y / SCREEN_HEIGHT }),
        approveLabel: click,
      };
    },
    buildAsk: (input, expect) => ({
      kind: 'screen-click',
      x: input.x,
      y: input.y,
      button: input.button ?? 'left',
      expect,
    }),
  });
}
