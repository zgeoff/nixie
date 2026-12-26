import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CHANGE_IMPACT,
  IDLE_BLOCKS,
  MARKDOWN_CHARS,
  SCREEN_KINDS,
  SCREEN_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { Block } from '../events/constants.ts';
import { stagePicture } from '../pictures/stage-picture.ts';
import type { StagedPicture } from '../pictures/stage-picture.ts';
import { writePicture } from '../pictures/write-picture.ts';
import type { ScreensParts } from '../types.ts';
import { fitField, refusals, screenIDField } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readScreen } from './read-screen.ts';

const idleBlock = z.union([
  z.strictObject({ markdown: z.string().min(1).describe('Text, such as "# Home".') }),
  z.strictObject({
    fileID: field.file({ types: ['image/*'] }).describe('A picture that you can open.'),
    fit: fitField,
  }),
]);

const input = z.strictObject({
  screenID: screenIDField,
  blocks: z
    .array(idleBlock)
    .max(IDLE_BLOCKS)
    .describe(
      'What it shows, from the top, with 20,000 characters of text in all. An empty list is a black screen.',
    ),
});

type PreparedBlock =
  | { readonly markdown: string }
  | { readonly picture: StagedPicture; readonly fit: 'whole' | 'fill' };

const outputSchema = z.null();
const refusalSchema = z.discriminatedUnion('kind', [refusals.noScreen, refusals.noPicture]);

export function buildSetIdle(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Sets what a screen shows while no show covers it and no region of its layout has a widget or a background. Use it for something that should stay up, such as a picture. To show something for a while, use screens_show. It works on a screen that is offline or off too.',
    input,
    content: ['blocks'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const chars = given.blocks
        .map((entry) => ('markdown' in entry ? entry.markdown.length : 0))
        .reduce((sum, count) => sum + count, 0);

      if (chars > MARKDOWN_CHARS) {
        return invalid(['blocks'], 'the texts have more than 20,000 characters together');
      }

      const found = await readScreen(tx, parts, given.screenID, {});

      return found.kind === 'refused' ? refuse({ kind: 'no-screen' }) : undefined;
    },
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [{ type: SCREEN_TYPE, id: given.screenID }],
    }),
    describe: (given) => ({
      sentence: 'Set what a screen shows while it is idle',
      fields: given.blocks.map((entry) =>
        'markdown' in entry
          ? { label: 'Text', value: entry.markdown }
          : { label: 'Picture', file: { type: FILE_SUBJECT_TYPE, id: entry.fileID } },
      ),
    }),
    prepare: async (given, context) => {
      const prepared: PreparedBlock[] = [];

      for (const entry of given.blocks) {
        const block: PreparedBlock =
          'markdown' in entry
            ? entry
            : {
                picture: await stagePicture(context, parts.files, entry.fileID),
                fit: entry.fit ?? 'whole',
              };

        prepared.push(block);
      }

      return prepared;
    },
    apply: async (tx, given, prepared) => {
      const found = await readScreen(tx, parts, given.screenID, {});

      if (found.kind === 'refused') {
        return refuse({ kind: 'no-screen' });
      }

      const screen = { type: SCREEN_TYPE, id: found.row.screen_id } as const;
      const blocks: Block[] = [];

      for (const entry of prepared) {
        if ('markdown' in entry) {
          blocks.push({ kind: 'markdown', text: entry.markdown });
        } else if (entry.picture.kind === 'refused') {
          return refuse(entry.picture.refusal);
        } else {
          const block = await writePicture(tx, parts, screen, { ...entry.picture, fit: entry.fit });

          blocks.push(block);
        }
      }

      await tx.append({
        kind: SCREEN_KINDS.idleSet,
        subject: screen,

        // each picture is in an event of its own, which copies its original
        copies: [],
        payload: { blocks },
      });

      return done(null);
    },
  });
}
