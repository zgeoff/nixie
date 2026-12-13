import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

export function buildNotebookWriteTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.write',
    loaded: true,
    description:
      'Writes a new note in your notebook and returns its ID. You see a note only when you ' +
      'open it with notebook.read or find it with notebook.find, so give it a descriptive ' +
      'title and tags. Use notebook.link to connect related notes and memories. When the ' +
      'notebook is full, the call is refused.',
    input: z.strictObject({
      title: titleInput,
      body: z
        .string()
        .min(1)
        .describe(
          'The text of the note, in markdown, up to 50,000 characters unless the deployment ' +
            'sets another limit. Split a longer text into notes linked part-of.',
        ),
      tags: tagsInput.exactOptional(),
      isPrivate: z
        .boolean()
        .exactOptional()
        .describe(
          "true asks {{ owner.name }} not to read the note in nixie's app. It changes " +
            'nothing for you. Leave it out for false.',
        ),
    }),
    output: z.strictObject({
      note: z.string().exactOptional(),
      version: wholeNumber().exactOptional(),
      ...refusalOutput,
    }),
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
      const input = call.input;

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
  });
}
