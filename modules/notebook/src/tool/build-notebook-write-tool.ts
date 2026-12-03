import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const writeArguments = z.object({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()).optional(),
  isPrivate: z.boolean().optional(),
});

export function buildNotebookWriteTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
    name: 'notebook.write',
    description:
      'Writes a new note in your notebook, your own workspace, and returns its ID. Use it for ' +
      'thinking too long or too unsettled for memory, such as research, a diary, or an ' +
      'argument with one of your memory items. For a short fact, use memory.remember. nixie ' +
      'never puts a note in a turn, and you see one only when you open it with notebook.read ' +
      'or find it with notebook.find, so give each note a title and tags that say what it ' +
      'holds. To tie a note to what it rests on or argues with, use notebook.link. When the ' +
      'notebook is full, the call is refused, and you forget a note to make room.',
    input: {
      type: 'object',
      properties: {
        title: titleInput,
        body: {
          type: 'string',
          minLength: 1,
          description:
            'The text of the note, in markdown, up to 50,000 characters unless the deployment ' +
            'sets another limit. Split a longer text ' +
            'into notes linked part-of.',
        },
        tags: tagsInput,
        isPrivate: {
          type: 'boolean',
          description:
            "true asks {{ owner.name }} not to read the note in nixie's app. It changes nothing " +
            'for you. Leave it out for false.',
        },
      },
      required: ['title', 'body'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        version: { type: 'integer' },
        ...refusalOutput,
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['title', 'body', 'tags'],
      results: {
        note: ownerData,
        version: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['title', 'body', 'tags']),
    run: async (call, context) => {
      const input = writeArguments.parse(call.input);

      const written = await readStore().write(buildNotebookCaller(context), {
        title: input.title,
        body: input.body,
        ...(input.tags === undefined ? {} : { tags: input.tags }),
        ...(input.isPrivate === undefined ? {} : { isPrivate: input.isPrivate }),
      });

      if (written.status === 'refused') {
        return { status: 'ok', ...refuseNote(written.refusal) };
      }

      return {
        status: 'ok',
        result: { note: written.shortID, version: written.version },
        record: { note: written.shortID, version: written.version },
        ...buildNoteHidden({ [written.shortID]: written.noteID }),
      };
    },
  };
}
