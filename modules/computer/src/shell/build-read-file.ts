import { fitPicture } from '@heynixie/files';
import type { StagedFile } from '@heynixie/files';
import { field } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import type { Acted } from '../act/build-act-operation.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import type { ActRefused } from '../act/types.ts';
import { MAX_FILE_BYTES, PART_CHARACTERS } from '../constants.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { collectTextParts } from '../page/collect-text-parts.ts';
import { writeOpened } from '../state/write-opened.ts';
import type { ComputerScope } from '../types.ts';
import { decodeText } from './decode-text.ts';
import { DISK_NOTE, shellInput } from './shell-input.ts';

const DESCRIPTION =
  'Reads a file of your computer: a text in parts, or a picture that you then see. Use it for what a command or a download left there. Another kind of file is refused, so turn it into text with computer_run, or hand it on with computer_export_file.';

export function buildReadFile(plan: ActPlan) {
  return buildActOperation(plan.files, {
    description: `${DESCRIPTION}${DISK_NOTE}`,
    input: z.strictObject({
      path: shellInput.path,
      part: z
        .int()
        .min(1)
        .optional()
        .describe('The part of a long text to read, from 1. The first when left out.'),
    }),
    output: z.object({
      path: z.string(),
      text: field.outsideText().optional(),
      part: z.int().optional(),
      parts: z.int().optional(),
      picture: field.file({ types: ['image/jpeg', 'image/png'], isShown: true }).optional(),
      isNewDisk: z.literal(true).optional(),
    }),
    opens: 'own',
    whileHeld: 'runs',
    reach: () => Promise.resolve({ hosts: [], changesData: false }),
    describe: (asked) => ({
      sentence: 'Read a file of the computer',
      fields: [{ label: 'File', value: asked.path }],
    }),
    attempt: (context, asked) => readFile(plan, context, asked),
    write: async (tx, written) => {
      const content = written.value;

      await writeOpened(tx, { ...written.by, isNewDisk: content.isNewDisk });

      if (content.picture !== undefined) {
        await plan.files.save(tx.wired, content.picture, {
          copies: [{ type: 'kernel.action', id: written.by.actionID }],
          isListed: false,
        });
      }

      return {
        path: written.input.path,
        ...(content.text === undefined
          ? {}
          : { text: content.text.words, part: content.text.part, parts: content.text.parts }),
        ...(content.picture === undefined ? {} : { picture: content.picture.staged }),
        ...(content.isNewDisk ? { isNewDisk: true as const } : {}),
      };
    },
  });
}

interface ReadInput {
  readonly path: string;
  readonly part?: number | undefined;
}

interface FileContent {
  readonly isNewDisk: boolean;
  readonly text?: { readonly words: string; readonly part: number; readonly parts: number };
  readonly picture?: StagedFile;
}

// The most pixels a picture's longer side keeps.
const LONG_EDGE = 1568;
const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

async function readFile(
  plan: ActPlan,
  context: AttemptContext<ComputerScope>,
  asked: ReadInput,
): Promise<ActRefused | Acted<FileContent>> {
  const read = await runDeskAsk(plan.desktop, context, {
    ask: { kind: 'read-file', path: asked.path, maxBytes: MAX_FILE_BYTES },
    opens: 'own',
    answers: 'file',
  });

  if (read.kind === 'refused') {
    return read;
  }

  const isNewDisk = read.isNewDisk;
  const bytes = Uint8Array.fromBase64(read.reply.base64);
  const text = decodeText(bytes);

  if (text !== null) {
    const parts = collectTextParts(text, PART_CHARACTERS);
    const part = asked.part ?? 1;
    const words = parts[part - 1];

    return words === undefined
      ? {
          kind: 'refused',
          reason: 'missing',
          message: `The file has ${String(parts.length)} parts.`,
          page: null,
        }
      : { kind: 'acted', value: { isNewDisk, text: { words, part, parts: parts.length } } };
  }

  const fitted = await fitPicture(bytes, { longEdge: LONG_EDGE, maxBytes: MAX_PICTURE_BYTES });

  if (fitted.kind !== 'picture') {
    return {
      kind: 'refused',
      reason: 'not-text',
      message:
        'The file is neither text nor a picture. Turn it into text with computer_run, or hand it on with computer_export_file.',
      page: null,
    };
  }

  const picture = await plan.files.stage(
    { name: toFileName(asked.path), mediaType: fitted.mediaType, bytes: fitted.bytes },
    context,
  );

  return { kind: 'acted', value: { isNewDisk, picture } };
}

export function toFileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}
