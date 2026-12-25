import { done, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import type { NoteLine } from '../../cards/build-note-lines.ts';
import { collectTagLines } from '../../cards/collect-tag-lines.ts';
import { buildItem } from '../../checklist/build-item.ts';
import { CHANGES_NOTES } from '../../constants.ts';
import { readVersionFacts } from '../../edits/read-version-facts.ts';
import { findRetireIssue } from '../../inputs/find-retire-issue.ts';
import { writeInput } from '../../inputs/write-input.ts';
import type { WriteInput } from '../../inputs/write-input.ts';
import { collectMergedTags } from '../../notes/collect-merged-tags.ts';
import { countNoteCharacters } from '../../notes/count-note-characters.ts';
import { getNoteText } from '../../notes/get-note-text.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import { readRetireDate } from '../../retire/read-retire-date.ts';
import type { NoteContent, NotebookParts, NotebookScope } from '../../types.ts';

const writeOutput = z.strictObject({
  noteID: noteIDSchema,
  shortID: z.string(),
  version: z.int(),
});

const writeRefusal = z.union([noteRefusals.tooLong, noteRefusals.full]);

type WriteRefusal = z.infer<typeof writeRefusal>;

export function buildWrite(
  parts: NotebookParts,
): Operation<NotebookScope, WriteInput, z.infer<typeof writeOutput>, WriteRefusal> {
  return {
    description:
      'Writes a new note in your notebook, as a Markdown text or a checklist, and returns its ID and version. Use it for research, a long thought, a list to check off, or a page you work from. You see a note only when you open it with notebook_read or find it with notebook_find, so give it a descriptive title and tags. To change a note, use notebook_edit, and to check off an item, notebook_edit_checklist. To remember one fact, use memory_remember.',
    input: writeInput,
    content: ['title', 'body', 'checklist', 'tags'],
    output: writeOutput,
    refusal: writeRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      if ((input.body === undefined) === (input.checklist === undefined)) {
        return invalid('body', 'pass body or checklist, and not both');
      }

      const refusal = await readWriteRefusal(tx, parts, input);

      return findRetireIssue(input) ?? (refusal === undefined ? undefined : refuse(refusal));
    },
    impact: () => CHANGES_NOTES,
    describe: (input) => ({
      sentence: input.isPrivate === true ? 'Write a private note' : 'Write a note',
      fields: buildNoteLines(collectWriteLines(input), input.isPrivate === true),
      approveLabel: 'Write note',
    }),
    isPrivate: (input) => input.isPrivate === true,
    apply: async (tx, input) => {
      const refusal = await readWriteRefusal(tx, parts, input);

      if (refusal !== undefined) {
        return refuse(refusal);
      }

      const retireAtMs = await readRetireDate(tx.wired, parts, input);

      const content: NoteContent = {
        ...buildWrittenText(input),
        title: input.title,
        tags: collectMergedTags(input.tags ?? []),
        isPrivate: input.isPrivate === true,
        retire: typeof retireAtMs === 'number' ? { atMs: retireAtMs, setAtMs: tx.nowMs } : null,
      };

      const written = await NOTEBOOK_NOTES.write(tx, content, {
        clear: await readVersionFacts(tx.wired, parts, tx.action, content),
      });

      invariant(written.kind === 'applied', () => `a new note is written, got ${written.kind}`);

      return done({
        noteID: toNoteID(written.item.item.id),
        shortID: written.item.shortID,
        version: written.item.version,
      });
    },
  };
}

async function readWriteRefusal(
  tx: ReadTx<NotebookScope>,
  parts: NotebookParts,
  input: WriteInput,
): Promise<WriteRefusal | undefined> {
  if (countNoteCharacters(buildWrittenText(input)) > parts.noteChars) {
    return { kind: 'too-long', maxChars: parts.noteChars };
  }

  const held = await tx.db
    .selectFrom('notebook_note_items')
    .select((select) => select.fn.countAll<number>().as('count'))
    .where('is_forgotten', '=', 0)
    .executeTakeFirst();

  return (held?.count ?? 0) >= parts.maxNotes
    ? { kind: 'full', maxNotes: parts.maxNotes }
    : undefined;
}

function buildWrittenText(input: WriteInput): Pick<NoteContent, 'body' | 'checklist'> {
  return input.checklist === undefined
    ? { body: input.body ?? '', checklist: null }
    : { body: null, checklist: input.checklist.map((item) => buildItem(item)) };
}

function collectWriteLines(input: WriteInput): readonly NoteLine[] {
  return [
    { label: 'Title', value: input.title, path: ['title'] },
    input.checklist === undefined
      ? { label: 'Text', value: input.body ?? '', path: ['body'] }
      : { label: 'Checklist', value: getNoteText(buildWrittenText(input)) },
    ...(input.tags === undefined || input.tags.length === 0 ? [] : collectTagLines(input.tags)),
  ];
}
