import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, untrusted } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const readArguments = z.object({
  note: z.string(),
  version: z.int().optional(),
  part: z.int().optional(),
  find: z.string().optional(),
});

export function buildNotebookReadTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
    name: 'notebook.read',
    description:
      'Opens a note from your notebook, where you keep thinking that is too long or too ' +
      'unsettled for memory. It returns the title, tags, body and version, with the links to ' +
      'and from the note. Use it before you edit a note, because notebook.edit needs the ' +
      'version you read for any change but an append. A long body comes in parts, cut at a paragraph break, and only part ' +
      '1 holds the links, at most 25 each way, with their totals. To follow more links, use ' +
      'notebook.walk. readAt is when you last read the note, or null the first time. On a ' +
      'private note, ownerOpenedAt is when {{ owner.name }} last opened it, or null.',
    input: {
      type: 'object',
      properties: {
        note: noteIDInput,
        version: {
          type: 'integer',
          minimum: 1,
          description: 'An older version to read, such as 2. Leave it out for the current version.',
        },
        part: {
          type: 'integer',
          minimum: 1,
          description:
            'The part to read, from 1. Leave it out for part 1. Pass part or find, not both.',
        },
        find: {
          type: 'string',
          minLength: 1,
          description:
            'Text to look for, in any case, such as "deposit". The result holds the part of its ' +
            'first match, with up to 10 matches. Pass part or find, not both.',
        },
      },
      required: ['note'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        version: { type: 'integer' },
        versionCount: { type: 'integer' },
        title: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        isPrivate: { type: 'boolean' },
        isRetired: { type: 'boolean' },
        retiredAt: { type: ['string', 'null'] },
        ownerOpenedAt: { type: ['string', 'null'] },
        body: { type: 'string' },
        part: { type: 'integer' },
        parts: { type: 'integer' },
        updatedAt: { type: 'string' },
        readAt: { type: ['string', 'null'] },
        links: { type: 'array' },
        backlinks: { type: 'array' },
        linkCount: { type: 'integer' },
        backlinkCount: { type: 'integer' },
        matches: { type: 'array' },
        ...refusalOutput,
      },
      additionalProperties: false,
    },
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
      const input = readArguments.parse(call.input);

      if (input.part !== undefined && input.find !== undefined) {
        return { status: 'error', message: 'pass part or find, not both' };
      }

      const read = await readStore().read({
        note: input.note,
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
  };
}
