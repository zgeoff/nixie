import type { PrepareRefusal, Prepared, ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildFailureRefusal } from '../call/build-failure-refusal';
import { connectionInput } from '../call/connection-input';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import { buildCardAttachment } from '../gmail/gmail-card';
import { parseItemID } from '../gmail/parse-item-id';
import { readCallContext } from '../gmail/read-call-context';
import type { GoogleDeps } from '../types';
import { driveArgumentsSchema } from './drive-arguments-schema';
import { driveDeclarations } from './drive-declarations';
import { driveToolNames } from './drive-tool-names';
import { fileInput } from './file-input';
import { pickDriveChangeRefusal } from './pick-drive-change-refusal';
import { readDriveFile } from './read-drive-file';

// drive.change: replaces the whole content of a file, and may rename it, queued. It refuses a file
// shared with anyone or in a shared drive, because a change there reaches each person who can read
// it. `prepare` reads the file for the card, and the attempt reads it again.
export function buildDriveChangeTool(deps: GoogleDeps): ToolDefinition {
  return {
    name: driveToolNames.change,
    description:
      'Replaces the whole content of a Google Doc or a text file in Drive, and can rename ' +
      'it. Use it to update a file you made with drive.create, or one {{ owner.name }} asks ' +
      'you to edit. Read the file first with drive.read, because the new text replaces ' +
      'everything. It refuses a file that anyone else can read, a file in a shared drive or ' +
      'the trash, and any other type, such as a Sheet or a PDF. It waits for ' +
      "{{ owner.name }}'s review unless an allow rule covers it. The result holds the file " +
      "ID and its link when it finishes within a few seconds, and the action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        file: fileInput,
        name: {
          type: ['string', 'null'],
          minLength: 1,
          maxLength: 255,
          description:
            'A new name for the file, such as "Trip plan". Leave it out to keep the name.',
        },
        text: {
          type: 'string',
          maxLength: 1_000_000,
          description:
            'The whole new content, up to 1,000,000 characters: Markdown for a Google Doc, ' +
            'and plain text for a text file.',
        },
        connection: connectionInput,
      },
      required: ['file', 'text'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { file: { type: 'string' }, link: { type: ['string', 'null'] } },
      required: ['file', 'link'],
      additionalProperties: false,
    },
    declaration: driveDeclarations.change,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, ['file']),
    prepare: async (input): Promise<Prepared | PrepareRefusal> => {
      const parsed = driveArgumentsSchema.change.safeParse(input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const context = await readCallContext(deps.access, input);

      const item = parseItemID(parsed.data.file);

      if (context === null || item === null) {
        return forgottenOutcome;
      }

      const read = await readDriveFile(deps.hosts, context, item.id);

      if (read.kind !== 'file') {
        return read.kind === 'missing'
          ? { status: 'error', message: `UNKNOWN_FILE: no file has the ID ${parsed.data.file}` }
          : buildFailureRefusal(read.failure);
      }

      const refusal = pickDriveChangeRefusal(read.file);

      if (refusal !== null) {
        return { status: 'error', message: refusal.message };
      }

      return {
        destinations: [],
        attachments: [
          buildCardAttachment({ name: read.file.name, rename: parsed.data.name ?? '' }),
        ],
      };
    },
    run: () =>
      Promise.resolve({ status: 'error', message: `${driveToolNames.change} runs only queued` }),
  };
}
