import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CHANGE_IMPACT,
  MARKDOWN_CHARS,
  MINUTE_MS,
  SCREEN_KINDS,
  SCREEN_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { Block } from '../events/constants.ts';
import { stagePicture } from '../pictures/stage-picture.ts';
import { writePicture } from '../pictures/write-picture.ts';
import type { ScreensParts } from '../types.ts';
import { fitField, minutesField, refusals, screenIDField } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readScreen } from './read-screen.ts';

const input = z.strictObject({
  screenID: screenIDField,
  markdown: z
    .string()
    .min(1)
    .max(MARKDOWN_CHARS)
    .describe('Text to show large, such as "# Dinner is ready". Leave it out to show a picture.')
    .optional(),
  fileID: field
    .file({ types: ['image/*'] })
    .describe('A picture that you can open. Leave it out to show text.')
    .optional(),
  fit: fitField,
  minutes: minutesField,
});

const outputSchema = z.object({ isWaiting: z.boolean() });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.noPicture,
]);

export function buildShow(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      "Covers a whole screen with one text or one picture, and brings back what was there when its minutes are over. Use it for something to see now. To fill one part of a screen, use screens_place, and for what an empty screen shows, use screens_set_idle. An offline screen shows it once it is back, and its minutes start then. It refuses a screen that is off, which only somebody at the screen can switch on. It doesn't notify {{ owner.name }}, who may not be looking at the screen.",
    input,
    content: ['markdown'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      if ((given.markdown === undefined) === (given.fileID === undefined)) {
        return invalid([], 'give markdown or fileID, and not both');
      }

      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [
        { type: SCREEN_TYPE, id: given.screenID },
        ...(given.fileID === undefined ? [] : [{ type: FILE_SUBJECT_TYPE, id: given.fileID }]),
      ],
    }),
    describe: (given) => ({
      sentence: 'Show something on a whole screen',
      fields:
        given.fileID === undefined
          ? [{ label: 'Text', value: given.markdown ?? '' }]
          : [{ label: 'Picture', file: { type: FILE_SUBJECT_TYPE, id: given.fileID } }],
    }),
    prepare: (given, context) =>
      given.fileID === undefined
        ? Promise.resolve(null)
        : stagePicture(context, parts.files, given.fileID),
    apply: async (tx, given, picture) => {
      const found = await readScreen(tx, parts, given.screenID, { isOn: true });

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      if (picture?.kind === 'refused') {
        return refuse(picture.refusal);
      }

      const screen = { type: SCREEN_TYPE, id: found.row.screen_id } as const;
      const isWaiting = !parts.live.isOnline(given.screenID, tx.nowMs);

      const block: Block =
        picture === null
          ? { kind: 'markdown', text: given.markdown ?? '' }
          : await writePicture(tx, parts, screen, { ...picture, fit: given.fit ?? 'whole' });

      await tx.append({
        kind: SCREEN_KINDS.shown,
        subject: screen,

        // a picture is in an event of its own, which copies its original
        copies: [],
        clear: {
          lastsMs: given.minutes === undefined ? null : given.minutes * MINUTE_MS,
          isWaiting,
        },
        payload: { block },
      });

      return done({ isWaiting });
    },
  });
}
