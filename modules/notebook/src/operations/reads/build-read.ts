import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { formatChecklist } from '../../checklist/format-checklist.ts';
import {
  LINKS_SHOWN,
  NOTE_READ_KIND,
  NOTE_SUBJECT_TYPE,
  PART_BYTES,
  READS_NOTES,
} from '../../constants.ts';
import { readInput } from '../../inputs/read-input.ts';
import type { ReadInput } from '../../inputs/read-input.ts';
import { hasPrivateWords } from '../../links/has-private-words.ts';
import { backlinkView, linkView } from '../../links/link-view.ts';
import { getNoteText } from '../../notes/get-note-text.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import { readNoteContent } from '../../reads/read-note-contents.ts';
import { readNoteLinks } from '../../reads/read-note-links.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { readPrivateOpened } from '../../reads/read-private-opened.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import { pickReadPart } from '../../text/pick-read-part.ts';
import type { NoteContent, NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const textMatch = z.strictObject({ part: z.int(), text: z.string() });

const readNote = z.strictObject({
  kind: z.literal('note'),
  noteID: noteIDSchema,
  shortID: z.string(),
  version: z.int(),
  newestVersion: z.int(),

  // less than newestVersion when an import left out a version that could not be read
  versionCount: z.int(),
  versionAtMs: field.time(),
  title: z.string(),
  tags: z.array(z.string()),
  isPrivate: z.boolean(),
  isRetired: z.boolean(),
  isChecklist: z.boolean(),
  checkedCount: z.int(),

  // null for the user's own read of a private note, which open-private opens
  body: z.string().nullable(),
  part: z.int(),
  parts: z.int(),
  matches: z.array(textMatch).optional(),

  // only with part 1 or the whole text
  links: z.array(linkView).optional(),
  linkCount: z.int().optional(),
  linkedFrom: z.array(backlinkView).optional(),
  linkedFromCount: z.int().optional(),
  retireAtMs: field.time().nullable(),
  retiredAtMs: field.time().nullable(),

  // when the assistant read it before this
  readAtMs: field.time().nullable(),

  // when the user last opened it, for a private note
  privateOpenedAtMs: field.time().nullable(),
});

const readOutput = z.discriminatedUnion('kind', [
  readNote,
  z.strictObject({ kind: z.literal('private'), noteID: noteIDSchema }),
]);

const readRefusal = z.union([
  noteRefusals.notFound,
  noteRefusals.noVersion,
  noteRefusals.noTextMatch,
  noteRefusals.noPart,
]);

type ReadOutput = z.infer<typeof readOutput>;

type ReadRefusal = z.infer<typeof readRefusal>;

export function buildRead(
  parts: NotebookParts,
): Operation<NotebookScope, ReadInput, ReadOutput, ReadRefusal> {
  return {
    description:
      'Opens a note from your notebook, and returns its title, tags, text and version, with the links to and from it. Use it before you edit a note, because notebook_edit needs the version you read for any change but an append. A long text comes in parts, cut at a paragraph break, and only part 1 holds the links, at most 25 each way, with their totals. To follow more links, use notebook_walk. readAt is when you last read the note, or null the first time. On a private note, privateOpenedAt is when {{ owner.name }} last opened it, or null.',
    input: readInput,
    content: ['find'],
    output: readOutput,
    refusal: readRefusal,
    describeRefusal: describeNoteRefusal,
    check: (input) =>
      input.part !== undefined && input.find !== undefined
        ? { kind: 'invalid', path: ['find'], message: 'pass part or find, not both' }
        : undefined,
    impact: () => READS_NOTES,
    recordsUse: [NOTE_READ_KIND],
    describe: () => ({ sentence: 'Read a note', fields: [] }),
    isPrivate: (_input, output) => {
      if (output.kind !== 'note') {
        return false;
      }

      const shown = [
        ...(output.links ?? []).map((link) => ({
          isPrivate: link.isPrivate,
          gone: link.isGone ? link.to : null,
        })),
        ...(output.linkedFrom ?? []).map((link) => ({ isPrivate: link.isPrivate, gone: null })),
      ];

      return output.isPrivate || shown.some((link) => hasPrivateWords(link));
    },
    apply: async (tx, input) => {
      const row = await readNoteRow(tx, input.noteID);

      if (row === null) {
        return refuse({ kind: 'not-found' });
      }

      // A note that can't be read is unknown, its older versions too.
      if ((await readNoteContent(tx, row.noteID)) === null) {
        return refuse({ kind: 'not-found' });
      }

      const noteID = toNoteID(row.noteID);
      const reader = buildReader(parts, tx.action, input.showPrivate);

      if (!isNoteShown(reader, row)) {
        return done({ kind: 'private', noteID });
      }

      const note = { type: NOTE_SUBJECT_TYPE, id: row.noteID } as const;

      const read = await NOTEBOOK_NOTES.read(tx, note, input.version ?? row.version);

      if (read.kind === 'damaged') {
        return refuse({ kind: 'not-found' });
      }

      if (read.kind !== 'found') {
        return refuse({ kind: 'no-version', version: row.version });
      }

      const content = read.item.body;
      const shown = pickShownText(input, content, reader.isOwner && row.isPrivate);

      if (shown.kind === 'refused') {
        return shown;
      }

      const links =
        shown.part === 1
          ? await readNoteLinks(tx, parts, {
              action: tx.action,
              reader,
              noteID: row.noteID,
              limit: input.part === 'all' ? null : LINKS_SHOWN,
            })
          : null;

      const privateOpenedAtMs = row.isPrivate ? await readPrivateOpened(tx, row) : null;

      if (!reader.isOwner) {
        await tx.append({ kind: NOTE_READ_KIND, subject: note, clear: { version: row.version } });
      }

      return done({
        kind: 'note',
        noteID,
        shortID: row.shortID,
        version: read.item.version,
        newestVersion: row.version,
        versionCount: row.version - row.firstVersion + 1,
        versionAtMs: read.item.atMs,
        title: content.title,
        tags: [...content.tags],
        isPrivate: row.isPrivate,
        isRetired: row.isRetired,
        isChecklist: content.checklist !== null,
        checkedCount: (content.checklist ?? []).filter((item) => item.isChecked).length,
        body: shown.body,
        part: shown.part,
        parts: shown.parts,
        ...(shown.matches === null ? {} : { matches: [...shown.matches] }),
        ...(links === null
          ? {}
          : { ...links, links: [...links.links], linkedFrom: [...links.linkedFrom] }),
        retireAtMs: row.retireAtMs,
        retiredAtMs: row.isRetired ? await readRetiredAt(tx, row) : null,
        readAtMs: row.readAtMs,
        privateOpenedAtMs,
      });
    },
  };
}

// The user's own read of a private note says nothing of its text, so words to find in it do nothing.
function pickShownText(input: ReadInput, content: NoteContent, isFolded: boolean) {
  if (isFolded) {
    return { kind: 'shown', body: null, part: 1, parts: 1, matches: null } as const;
  }

  const text =
    content.checklist === null
      ? getNoteText(content)
      : formatChecklist(content.checklist, { includesChecked: input.includeChecked === true });

  return pickReadPart(text, { part: input.part, find: input.find, partBytes: PART_BYTES });
}

async function readRetiredAt(
  tx: ApplyTx<NotebookScope, never>,
  row: NoteRow,
): Promise<number | null> {
  const retired = await tx.db
    .selectFrom('notebook_note_changes')
    .select((select) => select.fn.max('at_ms').as('at_ms'))
    .where('item_id', '=', row.noteID)
    .where('kind', '=', 'retire')
    .executeTakeFirst();

  return retired?.at_ms ?? null;
}
