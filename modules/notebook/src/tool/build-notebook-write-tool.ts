import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { checklistEntry } from '../checklist/types';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';
import { parseRetireAt, retireAtDescription, retireAtInput } from './retire-at-input';

export function buildNotebookWriteTool(
  readStore: () => NotebookToolStore,
  zone = 'UTC',
): ToolDefinition {
  return defineTool({
    name: 'notebook.write',
    loaded: true,
    description:
      'Writes a new page or checklist and returns its ID. Pass body or checklist. You see a note only when you ' +
      'open it with notebook.read or find it with notebook.find, so give it a descriptive ' +
      'title and tags. Use notebook.link to connect related notes and memories. When the ' +
      'notebook is full, the call is refused.',
    input: z.strictObject({
      title: titleInput,
      body: z
        .string()
        .min(1)
        .exactOptional()
        .describe(
          'The text of the note, in markdown, up to 50,000 characters unless the deployment ' +
            'sets another limit. Split a longer text into notes linked part-of.',
        ),
      checklist: z
        .array(checklistEntry)
        .exactOptional()
        .describe(
          'Initial items in order, numbered from 1. Pass [] for an empty checklist. Use notebook.edit_checklist to change items.',
        ),
      retireAt: retireAtInput
        .exactOptional()
        .describe(`${retireAtDescription} Leave it out to keep the note active.`),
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
      content: ['title', 'body', 'tags', 'checklist'],
      results: {
        note: ownerData,
        version: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['title', 'body', 'tags', 'checklist']),
    run: async (call, context) => {
      const input = call.input;

      if ((input.body === undefined) === (input.checklist === undefined)) {
        return {
          status: 'error',
          message: 'pass either body for a page or checklist for a checklist',
        };
      }

      const written = await readStore().write(buildNotebookCaller(context), {
        title: input.title,
        ...(input.body === undefined ? { checklist: input.checklist ?? [] } : { body: input.body }),
        ...(input.retireAt === undefined ? {} : { retireAt: parseRetireAt(input.retireAt, zone) }),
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
