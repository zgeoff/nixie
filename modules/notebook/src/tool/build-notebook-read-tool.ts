import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, untrusted } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const outputSchema = z.strictObject({
  note: z.string().exactOptional(),
  version: wholeNumber().exactOptional(),
  versionCount: wholeNumber().exactOptional(),
  title: z.string().exactOptional(),
  tags: z.array(z.string()).exactOptional(),
  isPrivate: z.boolean().exactOptional(),
  isRetired: z.boolean().exactOptional(),
  isChecklist: z.boolean().exactOptional(),
  checkedCount: wholeNumber().exactOptional(),
  retireAt: z.string().exactOptional(),
  retiredAt: z.string().nullable().exactOptional(),
  ownerOpenedAt: z.string().nullable().exactOptional(),
  body: z.string().exactOptional(),
  part: wholeNumber().exactOptional(),
  parts: wholeNumber().exactOptional(),
  updatedAt: z.string().exactOptional(),
  readAt: z.string().nullable().exactOptional(),
  links: z.array(z.unknown()).exactOptional(),
  backlinks: z.array(z.unknown()).exactOptional(),
  linkCount: wholeNumber().exactOptional(),
  backlinkCount: wholeNumber().exactOptional(),
  matches: z.array(z.unknown()).exactOptional(),
  ...refusalOutput,
});

export function buildNotebookReadTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.read',
    loaded: true,
    description:
      'Opens a note from your notebook. It returns the title, tags, body and version, with the links to ' +
      'and from the note. Use it before you edit a note, because notebook.edit needs the ' +
      'version you read for any change but an append. A long body comes in parts, cut at a paragraph break, and only part ' +
      '1 holds the links, at most 25 each way, with their totals. To follow more links, use ' +
      'notebook.walk. readAt is when you last read the note, or null the first time. On a ' +
      'private note, ownerOpenedAt is when {{ owner.name }} last opened it, or null.',
    input: z.strictObject({
      note: noteIDInput,
      includeChecked: z
        .boolean()
        .exactOptional()
        .describe(
          'true shows checked items too. Leave it out to see only open items on a checklist.',
        ),
      version: wholeNumber()
        .min(1)
        .exactOptional()
        .describe('An older version to read, such as 2. Leave it out for the current version.'),
      part: wholeNumber()
        .min(1)
        .exactOptional()
        .describe(
          'The part to read, from 1. Leave it out for part 1. Pass part or find, not both.',
        ),
      find: z
        .string()
        .min(1)
        .exactOptional()
        .describe(
          'Text to look for, in any case, such as "deposit". The result holds the part of ' +
            'its first match, with up to 10 matches. Pass part or find, not both.',
        ),
    }),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: ['find'],
      results: {
        note: ownerData,
        version: ownerData,
        versionCount: ownerData,
        title: untrusted,
        tags: untrusted,
        isChecklist: ownerData,
        checkedCount: ownerData,
        retireAt: ownerData,
        isPrivate: ownerData,
        isRetired: ownerData,
        retiredAt: ownerData,
        ownerOpenedAt: ownerData,
        body: untrusted,
        part: ownerData,
        parts: ownerData,
        updatedAt: ownerData,
        readAt: ownerData,
        links: untrusted,
        backlinks: untrusted,
        linkCount: ownerData,
        backlinkCount: ownerData,
        matches: untrusted,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['find']),
    run: async (call) => {
      const input = call.input;

      if (input.part !== undefined && input.find !== undefined) {
        return { status: 'error', message: 'pass part or find, not both' };
      }

      const read = await readStore().read({
        note: input.note,
        ...(input.includeChecked === undefined ? {} : { includeChecked: input.includeChecked }),
        ...(input.version === undefined ? {} : { version: input.version }),
        ...(input.part === undefined ? {} : { part: input.part }),
        ...(input.find === undefined ? {} : { find: input.find }),
      });

      if (read.status === 'refused') {
        return { status: 'ok', ...refuseNote(read.refusal) };
      }

      const shownNote = read.view['note'];
      const hiddenIDs = typeof shownNote === 'string' ? { [shownNote]: read.noteID } : {};

      return {
        status: 'ok',
        result: read.view,
        record: {
          note: read.view['note'] ?? null,
          version: read.view['version'] ?? null,
          part: read.view['part'] ?? null,
          parts: read.view['parts'] ?? null,
        },
        ...buildNoteHidden(hiddenIDs),
      };
    },
  });
}
