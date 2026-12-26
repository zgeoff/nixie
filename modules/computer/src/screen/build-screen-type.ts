import { isAddressBarChord, parseChord } from '@heynixie/computer-wire';
import { invalid } from '@heynixie/kernel';
import { z } from 'zod';
import { refuseAct } from '../act/refuse-act.ts';
import { refuseStop } from '../act/refuse-stop.ts';
import { MAX_TYPED_CHARACTERS } from '../constants.ts';
import type { FrontWindow } from '../state/view-payload.ts';
import type { ComputerOptions } from '../types.ts';
import { buildScreenAct, describeScreen, nameTarget } from './build-screen-act.ts';
import type { ScreenPlan } from './run-screen-ask.ts';
import { SCREEN_ACT_NOTE, SCREEN_NOTE, screenInput } from './screen-input.ts';

const DESCRIPTION =
  'Types text, or presses one key or key combination, in the window in front on the screen of your computer. Use it for what the browser tools cannot reach, after a click put the cursor where you want it. A text that holds a secret is refused.';

export function buildScreenType(plan: ScreenPlan & Pick<ComputerOptions, 'scanText'>) {
  return buildScreenAct(plan, {
    description: `${DESCRIPTION}${SCREEN_NOTE}${SCREEN_ACT_NOTE}`,
    input: z.strictObject({
      viewID: screenInput.viewID,
      text: z
        .string()
        .min(1)
        .max(MAX_TYPED_CHARACTERS)
        .optional()
        .describe('The text to type, up to 1,000 characters. Pass text or keys, and not both.'),
      keys: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe('One key press, such as Enter, shift+Tab or ctrl+a.'),
    }),
    pins: { viewID: 'any', text: 'any', keys: 'any' },
    content: ['text'],
    isLook: false,
    check: (input, front) => {
      if ((input.text === undefined) === (input.keys === undefined)) {
        return invalid([], 'pass text or keys, and not both');
      }

      if (input.keys !== undefined) {
        return checkKeys(input.keys, front);
      }

      return plan.scanText(input.text ?? '', { shapes: true }) === null
        ? undefined
        : refuseAct('holds-secret', 'The text holds a secret, which the window would get.');
    },
    describe: (input, target) => ({
      sentence: `${input.keys === undefined ? 'Type on' : 'Press a key on'} ${nameTarget(target)}`,
      fields: [
        input.keys === undefined
          ? {
              label: 'Types',
              value: input.text ?? '',
              edit: { path: ['text'], kind: 'text' as const },
            }
          : { label: 'Presses', value: input.keys },
        ...describeScreen(target, null),
      ],
      approveLabel: input.keys === undefined ? 'Type' : 'Press',
    }),
    buildAsk: (input, expect) => ({
      kind: 'screen-type',
      typed:
        input.keys === undefined
          ? { kind: 'text', text: input.text ?? '' }
          : { kind: 'keys', keys: input.keys },
      expect,
    }),
  });
}

function checkKeys(keys: string, front: FrontWindow) {
  const chord = parseChord(keys);

  if (chord === null) {
    return refuseStop('unknown-keys');
  }

  return front.kind === 'browser' && isAddressBarChord(chord)
    ? refuseStop('address-bar')
    : undefined;
}
