import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { QueryVector, SearchResult } from '@heynixie/search';
import { z } from 'zod';
import { MIN_SIMILARITY, NOTES_PER_PAGE, NOTE_SUBJECT_TYPE, READS_NOTES } from '../../constants.ts';
import { findInput } from '../../inputs/find-input.ts';
import type { FindInput } from '../../inputs/find-input.ts';
import { getNoteText } from '../../notes/get-note-text.ts';
import { hasEveryTag } from '../../notes/has-every-tag.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import { buildNoteSummary, noteSummary, readLinkedFromCounts } from '../../reads/note-summary.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import { pickMatchPassage } from '../../text/pick-match-passage.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const foundNote = noteSummary.extend({
  // the text around the best match, or null for the user's own search of a private note
  match: z.string().nullable(),
  score: z.number().optional(),
  similarity: z.number().optional(),
});

const findOutput = z.strictObject({
  notes: z.array(foundNote),
  next: z.int().nullable(),

  // words when a search by meaning wasn't ready
  searchedBy: z.enum(['words', 'meaning', 'both']),

  // whether the search by meaning missed notes, such as one written a moment ago
  isMeaningPartial: z.boolean(),
});

type FindOutput = z.infer<typeof findOutput>;

const NO_VECTOR = { kind: 'none', reason: 'no-text' } as const satisfies QueryVector;

export function buildFind(
  parts: NotebookParts,
): Operation<NotebookScope, FindInput, FindOutput, never, QueryVector> {
  return {
    description:
      'Finds notes in your notebook, 20 a page, best first, and returns each with its ID, title, tags, version and the text around the best match. It ranks notes by their words and their meaning. Use it to find a note before you read or edit it, and before you write one that may exist. To list notes without a search, use notebook_list. A note written or edited a few seconds ago matches by its words only, until isMeaningPartial turns false. When next is not null, more notes are left.',
    input: findInput,
    content: ['query', 'tags'],
    output: findOutput,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'Find notes', fields: [] }),
    isPrivate: (_input, output) => output.notes.some((note) => note.isPrivate),
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.notes.map((note) => note.noteID),
      ),
    prepare: (input) =>
      input.by === 'words' ? Promise.resolve(NO_VECTOR) : parts.search.encodeQuery(input.query),
    apply: async (tx, input, vector) => {
      const reader = buildReader(parts, tx.action, input.showPrivate);

      const rows = await readNoteRows(tx);

      const listed = [...rows.values()].filter(
        (row) => isNoteShown(reader, row) && (input.include === 'all' || !row.isRetired),
      );

      const tags = input.tags ?? [];

      const tagged =
        tags.length === 0
          ? null
          : await readNoteContents(
              tx,
              listed.map((row) => row.noteID),
            );

      const visible = new Set(
        listed
          .map((row) => row.noteID)
          .filter((id) => tagged === null || hasEveryTag(tagged.get(id)?.tags ?? [], tags)),
      );

      const start = input.after ?? 0;

      // A search by meaning alone that isn't ready falls back to the words.
      const usesWords = input.by !== 'meaning' || vector.kind === 'none';

      // Every page ranks all the notes, because a limit cuts the words and the meaning before they
      // merge, and another limit gives another order.
      const found = parts.search.readHits({
        text: usesWords ? input.query : '',
        query: vector,
        limit: Math.max(1, visible.size),
        minSimilarity: MIN_SIMILARITY,
        isVisible: (subject) => subject.type === NOTE_SUBJECT_TYPE && visible.has(subject.id),
      });

      const hits = found.hits.slice(start, start + NOTES_PER_PAGE);

      const contents = await readNoteContents(
        tx,
        hits.map((hit) => hit.subject.id),
      );

      const counts = await readLinkedFromCounts(tx, reader, rows);

      const notes = hits.flatMap((hit) => {
        const row = rows.get(hit.subject.id);
        const content = contents.get(hit.subject.id);

        return row === undefined || content === undefined || content === null
          ? []
          : [
              {
                ...buildNoteSummary(row, content, counts),
                match:
                  reader.isOwner && row.isPrivate
                    ? null
                    : pickMatchPassage(getNoteText(content), input.query),
                ...(hit.score === undefined ? {} : { score: hit.score }),
                ...(hit.similarity === undefined ? {} : { similarity: hit.similarity }),
              },
            ];
      });

      return done({
        notes,
        next: found.hits.length > start + NOTES_PER_PAGE ? start + NOTES_PER_PAGE : null,
        ...pickSearchFacts(input, found),
      });
    },
  };
}

function pickSearchFacts(
  input: FindInput,
  found: SearchResult,
): Pick<FindOutput, 'searchedBy' | 'isMeaningPartial'> {
  if (input.by === 'words') {
    return { searchedBy: 'words', isMeaningPartial: false };
  }

  return {
    searchedBy: found.mode === 'keyword' ? 'words' : (input.by ?? 'both'),
    isMeaningPartial: found.fallback !== undefined,
  };
}
