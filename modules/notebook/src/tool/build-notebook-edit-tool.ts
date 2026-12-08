import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const changesSchema = z
  .array(
    z.strictObject({
      find: z
        .string()
        .min(1)
        .describe(
          'The exact text to replace, in the same case, such as "due in May". Each change ' +
            'applies to the result of the one before.',
        ),
      replace: z.string().describe('The text to put in its place, or "" to delete it.'),
      all: z
        .boolean()
        .exactOptional()
        .describe(
          'true replaces every match. Leave it out to need exactly one match, so a change ' +
            'that matches twice is refused.',
        ),
    }),
  )
  .min(1)
  .max(50)
  .exactOptional()
  .describe(
    'Up to 50 find and replace pairs, applied in order, such as [{ "find": "May", ' +
      '"replace": "June" }]. When one fails, none applies. Refusals number them from 0.',
  );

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
  changes: changesSchema,
  append: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to add at the end of the body, after any changes. It joins the body with no ' +
        'break, so start it with a new line when you want one.',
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

export function buildNotebookEditTool(readStore: () => NotebookToolStore): ToolDefinition {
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
      'changes nothing.',
    input: inputSchema,
    output: z.strictObject({
      note: z.string().exactOptional(),
      version: wholeNumber().exactOptional(),
      currentVersion: wholeNumber().exactOptional(),
      ...refusalOutput,
    }),
    declaration: {
      effects: ['note'],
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
