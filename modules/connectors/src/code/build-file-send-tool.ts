import { fileSendInputSchema } from '@heynixie/contract';
import type { fileSendResultSchema } from '@heynixie/contract';
import type { Log } from '@heynixie/log/records';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import type { z } from 'zod';
import { readImageEntry } from '../image/read-image-entry';
import type { CodeFileSendsTables } from './code-files-tables';
import { fileSendToolName } from './file-send-tool-name';
import { readCodeFileEntry } from './read-code-file-entry';

const fileSendInput = {
  type: 'object',
  properties: {
    file: {
      type: 'string',
      minLength: 1,
      maxLength: 100,
      description:
        "A file's ID from a code.run, computer.export_file or mail.save_attachment result in " +
        "this conversation, or an image's ID from image.list or image.draw, such as k3v9q2m7xa.",
    },
    caption: {
      type: 'string',
      minLength: 1,
      maxLength: 1000,
      description:
        'Plain text that shows under the file, such as "The chart for March". Leave it out for ' +
        'no caption.',
    },
  },
  required: ['file'],
  additionalProperties: false,
};

const fileSendOutput = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    name: { type: 'string' },
    bytes: { type: 'integer' },
    mediaType: { type: 'string' },
  },
  required: ['file', 'name', 'bytes', 'mediaType'],
  additionalProperties: false,
};

const fileSendDescription =
  'Shows {{ owner.name }} a file under your reply: an image inline, and any other file as a ' +
  'download. Use it to hand over a file that code.run wrote in this conversation, or a ' +
  'stored image, such as one you drew. Send one file per call. It sends nothing outside ' +
  'nixie, and it refuses a forgotten file and the output that code.run printed.';

export interface FileSendToolOptions {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;
}

export function buildFileSendTool(options: FileSendToolOptions): ToolDefinition {
  return {
    name: fileSendToolName,
    description: fileSendDescription,
    input: fileSendInput,
    output: fileSendOutput,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['caption'],
      results: {
        file: 'untrusted',
        name: 'untrusted',
        bytes: 'untrusted',
        mediaType: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call, context): Promise<ToolOutcome> => {
      const input = fileSendInputSchema.parse(call.input);

      const entry = await readCodeFileEntry(options.log, input.file);

      if (entry.kind === 'missing') {
        return sendImage(options.log, input.file);
      }

      if (entry.row.thread !== context.run.thread) {
        return { status: 'error', message: unknownMessage(input.file) };
      }

      if (entry.kind === 'forgotten') {
        return { status: 'error', message: `The file ${input.file} was forgotten.` };
      }

      if (entry.isStream) {
        return {
          status: 'error',
          message: `The file ${input.file} is the output of a code run, not a file it wrote. Send a file from its files list.`,
        };
      }

      const thread = context.run.thread;

      return {
        status: 'ok',
        result: {
          file: input.file,
          name: entry.name,
          bytes: entry.row.bytes,
          mediaType: entry.row.mediaType,
        } satisfies z.input<typeof fileSendResultSchema>,
        writeBeside: async (tx, resultSequence) => {
          await tx
            .$extendTables<CodeFileSendsTables>()
            .insertInto('code_file_sends')
            .values({ sequence: resultSequence, file_id: input.file, thread })
            .execute();
        },
      };
    },
  };
}

// An image resolves on every thread. Its bytes stay in the record that stored it, so a send holds
// no code_file_sends row, which only a code run's file can have.
async function sendImage(log: FileSendToolOptions['log'], id: string): Promise<ToolOutcome> {
  const image = await readImageEntry(log, id);

  if (image.kind === 'missing') {
    return { status: 'error', message: unknownMessage(id) };
  }

  if (image.kind === 'forgotten') {
    return { status: 'error', message: `The image ${image.row.image_id} was forgotten.` };
  }

  return {
    status: 'ok',
    result: {
      file: image.row.image_id,
      name: `${image.row.image_id}.png`,
      bytes: image.row.byte_count,
      mediaType: image.row.media_type,
    } satisfies z.input<typeof fileSendResultSchema>,
  };
}

function unknownMessage(id: string): string {
  return `No file of a code run on this thread and no image has the ID ${id}.`;
}
