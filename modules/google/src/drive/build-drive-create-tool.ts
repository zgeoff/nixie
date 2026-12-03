import type { ToolDefinition } from '@heynixie/tools/definition';
import { connectionInput } from '../call/connection-input';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import type { GoogleDeps } from '../types';
import { driveDeclarations } from './drive-declarations';
import { driveToolNames } from './drive-tool-names';

// drive.create: one new file in the root of My Drive, shared with no one, queued. `google_doc`
// imports the text as Markdown into a Google Doc, and `text` makes a plain text file.
export function buildDriveCreateTool(deps: GoogleDeps): ToolDefinition {
  return {
    name: driveToolNames.create,
    description:
      'Creates a Google Doc or a plain text file at the top of My Drive in a connected ' +
      'Google account, shared with no one. Use it when {{ owner.name }} wants something ' +
      'written down in Drive, such as a trip plan. You cannot pick a folder, and a second ' +
      'call with the same name makes a second file, so to update a file use drive.change. ' +
      "It waits for {{ owner.name }}'s review unless an allow rule covers it. The result " +
      'holds the file ID and its link when it finishes within a few seconds, and the ' +
      "action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 255,
          description: 'The name of the file, such as "Trip plan".',
        },
        text: {
          type: 'string',
          maxLength: 1_000_000,
          description:
            'The content, up to 1,000,000 characters: Markdown for a Google Doc, and plain ' +
            'text for a text file.',
        },
        as: {
          type: 'string',
          enum: ['google_doc', 'text'],
          description:
            'The kind of file: google_doc to turn the Markdown into a Google Doc, or text for ' +
            'a plain text file.',
        },
        connection: connectionInput,
      },
      required: ['name', 'text', 'as'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { file: { type: 'string' }, link: { type: ['string', 'null'] } },
      required: ['file', 'link'],
      additionalProperties: false,
    },
    declaration: driveDeclarations.create,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, []),
    run: () =>
      Promise.resolve({ status: 'error', message: `${driveToolNames.create} runs only queued` }),
  };
}
