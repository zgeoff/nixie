import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE, READS_FILES } from '../constants.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import { readOpenFile } from '../state/read-open-file.ts';
import type { FilesScope } from '../types.ts';
import { describeFileRefusal, fileRefusal } from './file-refusal.ts';

const edge = z.number().min(0).lt(1);
const share = z.number().gt(0).max(1);

const pictureRegion = z.object({
  left: edge.describe("Where the part starts, as a share of the picture's width. 0.5 is halfway."),
  top: edge.describe("Where the part starts, as a share of the picture's height."),
  width: share.describe("The part's width, as a share of the picture's width."),
  height: share.describe("The part's height, as a share of the picture's height."),
});

const lookInput = z.object({
  fileID: field
    .file({ types: ['image/*'] })
    .describe("The file's ID, as a message or a tool's result shows it, such as fle_3k9a."),
  region: pictureRegion
    .optional()
    .describe(
      'The part to enlarge in a direct call. Leave it out for the whole picture. In scripts, nixie.scripts.show always shows the whole picture.',
    ),
});

// A region beside a file that isShown is the part to show.
const lookOutput = z.object({
  picture: z.object({ file: field.file({ isShown: true }), region: pictureRegion.optional() }),
});

type LookOperation = Operation<
  FilesScope,
  z.infer<typeof lookInput>,
  z.infer<typeof lookOutput>,
  z.infer<typeof fileRefusal>
>;

// Names the picture and the part. Whoever shows the result makes the copy, so nothing here holds bytes.
export function buildLookAtFile(openRules: OpenRules): LookOperation {
  return {
    description:
      'Opens a picture. A direct call can enlarge a region to show small details. In a script, use await nixie.scripts.show({ file: result.picture.file }) to see the whole picture.',
    input: lookInput,
    output: lookOutput,
    refusal: fileRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-file'
        ? 'No file you can open has that ID. It may have been forgotten.'
        : describeFileRefusal(refusal),
    impact: () => READS_FILES,
    describe: (input) => ({
      sentence: input.region === undefined ? 'Look at a picture' : 'Look at part of a picture',
      fields: [{ label: 'Picture', file: { type: FILE_SUBJECT_TYPE, id: input.fileID } }],
    }),
    apply: async (tx, input) => {
      // Reading the record makes the file a source of the result, which a forget of the file then takes.
      const saved = await readOpenFile(tx, openRules, input.fileID, {
        kind: 'action',
        action: tx.action,
      });

      if (saved?.kind !== 'saved') {
        return refuse({ kind: saved === null ? ('no-file' as const) : ('damaged' as const) });
      }

      return done({
        picture: {
          file: input.fileID,
          ...(input.region === undefined ? {} : { region: input.region }),
        },
      });
    },
  };
}
