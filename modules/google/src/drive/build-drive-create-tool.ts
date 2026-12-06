import { boundedText, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import type { GoogleDeps } from '../types';
import { driveDeclarations } from './drive-declarations';
import { driveToolNames } from './drive-tool-names';

// drive.create: one new file in the root of My Drive, shared with no one, queued. `google_doc`
// imports the text as Markdown into a Google Doc, and `text` makes a plain text file.
export function buildDriveCreateTool(deps: GoogleDeps): ToolDefinition {
  return defineTool({
    name: driveToolNames.create,
    description:
      'Creates a Google Doc or a plain text file at the top of My Drive in a connected ' +
      'Google account, shared with no one. Use it when {{ owner.name }} wants something ' +
      'written down in Drive, such as a trip plan. You cannot pick a folder, and a second ' +
      'call with the same name makes a second file, so to update a file use drive.change. ' +
      "It waits for {{ owner.name }}'s review unless an allow rule covers it. The result " +
      'holds the file ID and its link when it finishes within a few seconds, and the ' +
      "action's ID otherwise.",
    input: z.strictObject({
      name: boundedText({ minLength: 1, maxLength: 255 }).describe(
        'The name of the file, such as "Trip plan".',
      ),
      text: boundedText({ maxLength: 1_000_000 }).describe(
        'The content, up to 1,000,000 characters: Markdown for a Google Doc, and plain ' +
          'text for a text file.',
      ),
      as: z
        .enum(['google_doc', 'text'])
        .describe(
          'The kind of file: google_doc to turn the Markdown into a Google Doc, or text for a plain text file.',
        ),
      connection: connectionInput.exactOptional(),
    }),
    output: z.strictObject({ file: z.string(), link: z.string().nullable() }),
    declaration: driveDeclarations.create,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, []),
    run: () =>
      Promise.resolve({ status: 'error', message: `${driveToolNames.create} runs only queued` }),
  });
}
