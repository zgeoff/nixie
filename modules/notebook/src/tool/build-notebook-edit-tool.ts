import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, tagsInput, titleInput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const changeArguments = z.object({
  find: z.string(),
  replace: z.string(),
  all: z.boolean().optional(),
});

const editArguments = z.object({
  note: z.string(),
  version: z.int().optional(),
  body: z.string().optional(),
  changes: z.array(changeArguments).optional(),
  append: z.string().optional(),
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  isPrivate: z.boolean().optional(),
});

export function buildNotebookEditTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
    name: 'notebook.edit',
    description:
      'Edits a note as a new version, and keeps every older version readable with ' +
      'notebook.read. Use it to correct, extend or retitle a note you read. Change the body ' +
      'one of 3 ways: changes, a list of find and replace pairs; body, a whole new body; or ' +
      'append, text added at the end. Every change but an append alone needs the version you ' +
      'read, so an edit never overwrites a version you have not seen. An append alone with ' +
      'no version never goes stale, so 2 tasks can append to one note. A refused edit ' +
      'changes nothing.',
    input: {
      type: 'object',
      properties: {
        note: noteIDInput,
        version: {
          type: 'integer',
          minimum: 1,
          description:
            'The version you read with notebook.read, such as 3. Leave it out only when append ' +
            'is the one change.',
        },
        body: {
          type: 'string',
          minLength: 1,
          description:
            'A whole new body, in markdown. Pass it on its own, without changes or append.',
        },
        changes: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            properties: {
              find: {
                type: 'string',
                minLength: 1,
                description:
                  'The exact text to replace, in the same case, such as "due in May". Each ' +
                  'change applies to the result of the one before.',
              },
              replace: {
                type: 'string',
                description: 'The text to put in its place, or "" to delete it.',
              },
              all: {
                type: 'boolean',
                description:
                  'true replaces every match. Leave it out to need exactly one match, so a ' +
                  'change that matches twice is refused.',
              },
            },
            required: ['find', 'replace'],
            additionalProperties: false,
          },
          description:
            'Up to 50 find and replace pairs, applied in order, such as [{ "find": "May", ' +
            '"replace": "June" }]. When one fails, none applies. Refusals number them from 0.',
        },
        append: {
          type: 'string',
          minLength: 1,
          description:
            'Text to add at the end of the body, after any changes. It joins the body with no ' +
            'break, so start it with a new line when you want one.',
        },
        title: titleInput,
        tags: { ...tagsInput, description: 'Tags that replace all the tags, or [] to clear them.' },
        isPrivate: {
          type: 'boolean',
          description:
            "true asks {{ owner.name }} not to read the note in nixie's app, and false lifts it. " +
            'It changes nothing for you. Leave it out to keep it as it is.',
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
        currentVersion: { type: 'integer' },
        ...refusalOutput,
      },
      additionalProperties: false,
    },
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
      const input = editArguments.parse(call.input);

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
  };
}
