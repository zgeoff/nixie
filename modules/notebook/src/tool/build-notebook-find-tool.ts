import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatUTC } from '../note/format-utc';
import { buildCursor } from '../read/read-found-notes';
import { cutResultLists } from './cut-result-lists';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, tagsInput, untrusted } from './one-line-pattern';

const findArguments = z.object({
  query: z.string().optional(),
  tags: z.array(z.string()).optional(),
  by: z.enum(['words', 'meaning', 'both']).optional(),
  order: z.enum(['newest', 'oldest']).optional(),
  after: z.string().optional(),
  includeRetired: z.boolean().optional(),
});

export function buildNotebookFindTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
    name: 'notebook.find',
    description:
      'Finds notes in your notebook, 20 a page, and returns each with its ID, title, tags and ' +
      'version. With a query, it ranks notes by their words and their meaning, and shows the ' +
      'text around the best match. Without one, it lists notes by their last edit. Use it to ' +
      'find a note before you read or edit it, and before you write one that may exist. A ' +
      'note written or edited a few seconds ago matches by words only until isMeaningPartial ' +
      'turns false. When next is not null, more notes are left.',
    input: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
          description:
            'What to look for, in words or in your own description, such as "flat deposit". ' +
            'A note matches on any of the words. Leave it out to list notes by their last edit.',
        },
        tags: {
          ...tagsInput,
          description:
            'Tags a note must all hold, in any case, such as ["research"]. Leave it out for ' +
            'notes with any tags.',
        },
        by: {
          type: 'string',
          enum: ['words', 'meaning', 'both'],
          description:
            'How a query matches: words, the words it holds; meaning, what it is about; or ' +
            'both. Leave it out for both.',
        },
        order: {
          type: 'string',
          enum: ['newest', 'oldest'],
          description:
            'The order of a list without a query, by last edit. oldest finds old notes to ' +
            'tidy. Leave it out for newest, and always with a query.',
        },
        after: {
          type: 'string',
          pattern: '^[0-9A-Za-z.]{1,40}$',
          description:
            "The page before's next value, to read the page after it, with the same other " +
            'fields. Leave it out for the first page.',
        },
        includeRetired: {
          type: 'boolean',
          description:
            'true lists retired notes too, each marked isRetired. Leave it out to leave them out.',
        },
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        notes: { type: 'array' },
        next: { type: ['string', 'null'] },
        isMeaningPartial: { type: 'boolean' },
      },
      required: ['notes', 'next', 'isMeaningPartial'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: ['query', 'tags'],
      results: { notes: untrusted, next: ownerData, isMeaningPartial: ownerData },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['query', 'tags']),
    run: async (call) => {
      const input = findArguments.parse(call.input);

      if (input.order !== undefined && input.query !== undefined) {
        return {
          status: 'error',
          message: 'order is for a list: leave query out, or leave order out',
        };
      }

      const found = await readStore().readFound({
        ...(input.query === undefined ? {} : { query: input.query }),
        ...(input.tags === undefined ? {} : { tags: input.tags }),
        ...(input.by === undefined ? {} : { by: input.by }),
        ...(input.order === undefined ? {} : { order: input.order }),
        ...(input.after === undefined ? {} : { after: input.after }),
        isRetiredShown: input.includeRetired === true,
      });

      const notes = found.notes.map((entry): JSONObject => ({
        note: entry.meta.shortID,
        title: entry.meta.title,
        tags: [...entry.meta.tags],
        version: entry.meta.version,
        ...(entry.isRetired ? { isRetired: true } : {}),
        updatedAt: formatUTC(entry.meta.editedAt),
        ...(entry.match === null ? {} : { match: entry.match }),
        ...(entry.score === null ? {} : { score: entry.score }),
      }));

      const cut = cutResultLists(
        { notes, next: found.next, isMeaningPartial: found.isMeaningPartial },
        ['notes'],
      );

      const shownCount = Array.isArray(cut['notes']) ? cut['notes'].length : 0;
      const lastShown = found.notes[shownCount - 1];

      // A cut page resumes after the last note shown, so no note falls between 2 pages.
      const result =
        shownCount === found.notes.length || lastShown === undefined
          ? cut
          : {
              ...cut,
              next:
                input.query === undefined
                  ? buildCursor(lastShown.meta)
                  : String(Number(input.after ?? '0') + shownCount),
            };

      return {
        status: 'ok',
        result,
        record: {
          notes: found.notes
            .slice(0, shownCount)
            .map((entry) => ({ note: entry.meta.shortID, version: entry.meta.version })),
        },
      };
    },
  };
}
