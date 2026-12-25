import { field } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import type { Acted } from '../act/build-act-operation.ts';
import { buildRefused } from '../act/refuse-act.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import type { ActRefused } from '../act/types.ts';
import { MAX_FILE_BYTES, PART_CHARACTERS } from '../constants.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { collectTextParts } from '../page/collect-text-parts.ts';
import { tellNewDisk } from '../session/tell-new-disk.ts';
import { writeOpened } from '../state/write-opened.ts';
import type { ComputerScope } from '../types.ts';
import { decodeText } from './decode-text.ts';
import { DISK_NOTE, shellInput } from './shell-input.ts';

const DESCRIPTION =
  'Reads a text file of your computer, in parts. Use it for what a command or a download left there. Any other kind of file is refused, so turn it into text with computer_run, or copy it out with computer_export_file.';

export function buildReadFile(plan: ActPlan) {
  return buildActOperation({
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
      text: field.outsideText(),
      part: z.int(),
      parts: z.int(),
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
      const { isNewDisk, ...content } = written.value;

      await writeOpened(tx, { ...written.by, isNewDisk });

      return {
        path: written.input.path,
        ...content,
        ...tellNewDisk(tx, plan.desktop.run),
      };
    },
  });
}

interface ReadInput {
  readonly path: string;
  readonly part?: number | undefined;
}

interface FileContent {
  readonly text: string;
  readonly part: number;
  readonly parts: number;
  readonly isNewDisk: boolean;
}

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

  const whole = decodeText(Uint8Array.fromBase64(read.reply.base64));

  if (whole === null) {
    return buildRefused(
      'not-text',
      'The file is not text. Turn it into text with computer_run, or copy it out with computer_export_file.',
    );
  }

  const parts = collectTextParts(whole, PART_CHARACTERS);
  const part = asked.part ?? 1;
  const text = parts[part - 1];

  return text === undefined
    ? buildRefused('missing', `The file has ${String(parts.length)} parts.`)
    : {
        kind: 'acted',
        value: { text, part, parts: parts.length, isNewDisk: read.isNewDisk },
      };
}
