import { bodyChangesSchema, defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';
import { parseRetireAt, retireAtDescription, retireAtInput } from './retire-at-input';

const inputSchema = z.strictObject({
  note: noteIDInput,
  version: wholeNumber()
    .min(1)
    .exactOptional()
    .describe(
      'The version you read with notebook.read, such as 3. Leave it out only when ' +
        'append is the one change.',
    ),
  body: z
    .string()
    .min(1)
    .exactOptional()
    .describe('A whole new body, in markdown. Pass it on its own, without changes or append.'),
  changes: bodyChangesSchema,
  append: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to add at the end of the body, after any changes. It joins the body with no ' +
        'break, so start it with a new line when you want one.',
    ),
  retireAt: retireAtInput
    .nullable()
    .exactOptional()
    .describe(
      `${retireAtDescription} Pass null to clear the date. Leave it out to keep the current date.`,
    ),
  title: titleInput.exactOptional(),
  tags: tagsInput.exactOptional().describe('Tags that replace all the tags, or [] to clear them.'),
  isPrivate: z
    .boolean()
    .exactOptional()
    .describe(
      "true asks {{ owner.name }} not to read the note in nixie's app, and false lifts " +
        'it. It changes nothing for you. Leave it out to keep it as it is.',
    ),
});

const outputSchema = z.strictObject({
  note: z.string().exactOptional(),
  version: wholeNumber().exactOptional(),
  currentVersion: wholeNumber().exactOptional(),
  ...refusalOutput,
});

export function buildNotebookEditTool(
  readStore: () => NotebookToolStore,
  zone = 'UTC',
): ToolDefinition {
  return defineTool({
    name: 'notebook.edit',
    loaded: true,
    description:
      'Edits a note as a new version, and keeps every older version readable with ' +
      'notebook.read. Use it to correct, extend or retitle a note you read. Change the body ' +
      'one of 3 ways: changes, a list of find and replace pairs; body, a whole new body; or ' +
      'append, text added at the end. Every change but an append alone needs the version you ' +
      'read, so an edit never overwrites a version you have not seen. An append alone with ' +
      'no version never goes stale, so 2 tasks can append to one note. A refused edit ' +
      'changes nothing. For checklist items use notebook.edit_checklist.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['body', 'changes', 'append', 'title', 'tags'],
      results: {
        note: ownerData,
        version: ownerData,
        currentVersion: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['body', 'changes', 'append', 'title', 'tags']),
    run: async (call, context) => {
      const input = call.input;

      const edited = await readStore().edit(buildNotebookCaller(context), input.note, {
        ...(input.retireAt === undefined
          ? {}
          : { retireAt: input.retireAt === null ? null : parseRetireAt(input.retireAt, zone) }),
        ...(input.version === undefined ? {} : { version: input.version }),
        ...(input.body === undefined ? {} : { body: input.body }),
        ...(input.changes === undefined ? {} : { changes: input.changes }),
        ...(input.append === undefined ? {} : { append: input.append }),
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.tags === undefined ? {} : { tags: input.tags }),
        ...(input.isPrivate === undefined ? {} : { isPrivate: input.isPrivate }),
      });

      if (edited.status === 'refused') {
        return { status: 'ok', ...refuseNote(edited.refusal) };
      }

      return {
        status: 'ok',
        result: { note: edited.shortID, version: edited.version },
        record: { note: edited.shortID, version: edited.version },
        ...buildNoteHidden({ [edited.shortID]: edited.noteID }),
      };
    },
  });
}
