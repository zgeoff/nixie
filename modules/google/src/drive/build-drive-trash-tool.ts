import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import { buildCardAttachment } from '../gmail/gmail-card';
import type { GoogleDeps } from '../types';
import { driveDeclarations } from './drive-declarations';
import { driveToolNames } from './drive-tool-names';
import { fileInput } from './file-input';
import { readDriveTrashTarget } from './read-drive-trash-target';

export function buildDriveTrashTool(deps: GoogleDeps): ToolDefinition {
  return defineTool({
    name: driveToolNames.trash,
    description:
      'Moves one private file owned by the connected account in My Drive to trash. Use ' +
      'drive.search to find its ID. Returns the file ID on success, or an approval or action ID ' +
      'while waiting. Folders, shared files and shared drives are excluded. Google permanently ' +
      'deletes files after 30 days in trash.',
    input: z.strictObject({ file: fileInput, connection: connectionInput.exactOptional() }),
    output: z.strictObject({ file: z.string(), trashed: z.literal(true) }),
    declaration: driveDeclarations.trash,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, ['file']),
    prepare: async (input) => {
      const target = await readDriveTrashTarget(deps, input);

      if (target.status === 'error') {
        return target;
      }

      return {
        destinations: [],
        attachments: [buildCardAttachment(target.card)],
        isKeptWhenAllowed: true,
      };
    },
    run: () => Promise.resolve({ status: 'error', message: 'drive.trash runs only queued' }),
  });
}
