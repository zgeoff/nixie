import type { JsonObject, Ref } from '@heynixie/core';
import { RUN_SUBJECT_TYPE } from '../constants.ts';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface CodeToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The run whose output or file a done result holds, so forgetting it erases the transcript's copy.
  readonly sources?: (value: unknown) => readonly Ref[];
}

export const CODE_TOOL_SPECS: readonly CodeToolSpec[] = [
  {
    name: 'code_run',
    description:
      'Runs a short program in a sandbox of its own, with no network, and returns what it printed ' +
      'and each file it wrote under out/. Use it to compute, convert or chart data. The program ' +
      'runs for at most 60 s with 512 MiB of memory, and up to 50 files of 20 MiB in total come ' +
      'back, each with an ID that a later code_run or code_send_file can use.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['language', 'program'],
      properties: {
        language: {
          type: 'string',
          enum: ['python', 'javascript', 'typescript', 'bash'],
          description:
            'The language of the program: python, javascript or typescript, which Bun runs, or bash.',
        },
        program: {
          type: 'string',
          minLength: 1,
          maxLength: 100_000,
          description:
            'The program, which runs as one file in the work folder and writes the files it returns under out/.',
        },
        files: {
          type: 'array',
          maxItems: 50,
          description:
            'Input files, each at its path in the work folder, such as [{"path": "orders.csv", "file": "3f2b8c1e-6d4a-4f7b-9a21-5c0e8d7b4a19"}]. Leave it out for none.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['path', 'file'],
            properties: {
              path: {
                type: 'string',
                pattern: '^[A-Za-z0-9._/-]+$',
                maxLength: 200,
                description:
                  'Where the file lands, relative to the work folder and outside out/, such as data/orders.csv.',
              },
              file: {
                type: 'string',
                description:
                  'The ID of a file an earlier code_run wrote here, such as 3f2b8c1e-6d4a-4f7b-9a21-5c0e8d7b4a19.',
              },
            },
          },
        },
      },
    },
    operation: 'code.run',
    sources: readRunSource,
  },
  {
    name: 'code_send_file',
    description:
      'Shows the owner a file that a code_run wrote here, under your reply: an image inline, and ' +
      'any other file as a download. Send one file per call. It sends nothing outside nixie.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          description:
            "The file's ID from a code_run result, such as 3f2b8c1e-6d4a-4f7b-9a21-5c0e8d7b4a19.",
        },
        caption: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description:
            'Plain text that shows under the file, such as "The chart for March". Leave it out for none.',
        },
      },
    },
    operation: 'code.send-file',
    sources: readRunSource,
  },
];

function readRunSource(value: unknown): readonly Ref[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('run' in value) ||
    typeof value.run !== 'string'
  ) {
    return [];
  }

  return [{ type: RUN_SUBJECT_TYPE, id: value.run }];
}
