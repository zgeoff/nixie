import type { JSONObject } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatUTC } from '../note/format-utc';
import { buildCursor } from '../read/read-found-notes';
import { cutResultLists } from './cut-result-lists';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, tagsInput, untrusted } from './one-line-pattern';

const outputSchema = z.strictObject({
  notes: z.array(z.unknown()),
  next: z.string().nullable(),
  isMeaningPartial: z.boolean(),
});

export function buildNotebookFindTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.find',
    loaded: true,
    description:
      'Finds notes in your notebook, 20 a page, and returns each with its ID, title, tags and ' +
      'version. With a query, it ranks notes by their words and their meaning, and shows the ' +
      'text around the best match. Without one, it lists notes by their last edit. Use it to ' +
      'find a note before you read or edit it, and before you write one that may exist. A ' +
      'note written or edited a few seconds ago matches by words only until isMeaningPartial ' +
      'turns false. When next is not null, more notes are left.',
    input: z.strictObject({
      query: z
        .string()
        .min(1)
        .max(500)
        .exactOptional()
        .describe(
          'What to look for, in words or in your own description, such as "flat deposit". A ' +
            'note matches on any of the words. Leave it out to list notes by their last edit.',
        ),
      tags: tagsInput
        .exactOptional()
        .describe(
          'Tags a note must all hold, in any case, such as ["research"]. Leave it out for ' +
            'notes with any tags.',
        ),
      by: z
        .enum(['words', 'meaning', 'both'])
        .exactOptional()
        .describe(
          'How a query matches: words, the words it holds; meaning, what it is about; or ' +
            'both. Leave it out for both.',
        ),
      order: z
        .enum(['newest', 'oldest'])
        .exactOptional()
        .describe(
          'The order of a list without a query, by last edit. oldest finds old notes to ' +
            'tidy. Leave it out for newest, and always with a query.',
        ),
      after: z
        .string()
        .regex(/^[0-9A-Za-z.]{1,40}$/u)
        .exactOptional()
        .describe(
          "The page before's next value, to read the page after it, with the same other " +
            'fields. Leave it out for the first page.',
        ),
      includeRetired: z
        .boolean()
        .exactOptional()
        .describe(
          'true lists retired notes too, each marked isRetired. Leave it out to leave them out.',
        ),
    }),
    output: outputSchema,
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
      const input = call.input;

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
        ...(entry.meta.isChecklist === true ? { isChecklist: true } : {}),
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
  });
}
