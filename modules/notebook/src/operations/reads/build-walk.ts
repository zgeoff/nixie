import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE, READS_NOTES } from '../../constants.ts';
import { walkInput } from '../../inputs/walk-input.ts';
import type { WalkInput } from '../../inputs/walk-input.ts';
import { hasPrivateWords } from '../../links/has-private-words.ts';
import { linkFields } from '../../links/link-view.ts';
import { readWalk } from '../../links/read-walk.ts';
import type { WalkNode } from '../../links/read-walk.ts';
import { subjectSchema, toSubject } from '../../links/to-subject.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { hideGoneNoteReason } from '../../reads/hide-gone-note-reason.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readLinkReasons } from '../../reads/read-link-reasons.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NoteContent, NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const walkedRecord = z.strictObject({
  subject: subjectSchema,
  hops: z.int(),

  // the title of a note or the first words of another record, or null when it can't be read. A message
  // can quote anyone, so its words are marked as text from outside.
  title: field.outsideText().nullable(),
  isRetired: z.boolean(),
  isPrivate: z.boolean(),
});

const walkedLink = z.strictObject({ ...linkFields, fromNoteID: noteIDSchema, to: subjectSchema });

const walkOutput = z.strictObject({
  records: z.array(walkedRecord),
  links: z.array(walkedLink),
  gone: z.array(subjectSchema),

  // whether it stopped short of some records
  isCut: z.boolean(),
});

type WalkOutput = z.infer<typeof walkOutput>;

const MAX_RECORDS = 200;

export function buildWalk(
  parts: NotebookParts,
): Operation<NotebookScope, WalkInput, WalkOutput, z.infer<typeof noteRefusals.notFound>> {
  return {
    description:
      'Follows the links from a note, 1 to 3 links away and both ways, and returns each record it reaches with the links between them. Use it to see what a note connects to before you rely on it or change it. It returns titles and first words, never the text of a note, so open a note with notebook_read. gone lists what was forgotten, and the walk goes no further from it. It stops at 200 records, and then isCut is true.',
    input: walkInput,
    content: [],
    output: walkOutput,
    refusal: noteRefusals.notFound,
    describeRefusal: describeNoteRefusal,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'Follow the links of a note', fields: [] }),
    isPrivate: (_input, output) =>
      output.records.some((record) => record.isPrivate) ||
      output.gone.some((gone) => hasPrivateWords({ isPrivate: false, gone })),
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.records.map((record) => record.subject.id),
      ),
    apply: async (tx, input) => {
      const reader = buildReader(parts, tx.action, false);

      const all = await readNoteRows(tx);

      const start = all.get(input.noteID);

      if (start === undefined || !isNoteShown(reader, start)) {
        return refuse({ kind: 'not-found' });
      }

      const walked = await readWalk(tx, {
        startID: start.noteID,
        hops: input.hops ?? 1,
        types: input.types,
        maxRecords: MAX_RECORDS,
        isHidden: (noteID) => {
          const row = all.get(noteID);

          return row !== undefined && !isNoteShown(reader, row);
        },
      });

      const contents = await readNoteContents(
        tx,
        walked.nodes.flatMap((node) =>
          node.subject.type === NOTE_SUBJECT_TYPE ? [node.subject.id] : [],
        ),
      );

      if ((contents.get(start.noteID) ?? null) === null) {
        return refuse({ kind: 'not-found' });
      }

      const records: WalkOutput['records'] = [];

      for (const node of walked.nodes) {
        const words = await readWords(tx, parts, tx.action, { node, rows: all, contents });

        records.push({ subject: toSubject(node.subject), hops: node.hops, ...words });
      }

      const reasons = await readLinkReasons(tx, walked.links);

      return done({
        records,
        links: walked.links.map((link) => ({
          fromNoteID: toNoteID(link.from_id),
          item: link.item,
          to: toSubject({ type: link.to_type, id: link.to_id }),
          type: link.type,
          ...hideGoneNoteReason(reader, all, link, reasons.get(link.event_id)),
        })),
        gone: walked.gone.map((subject) => toSubject(subject)),
        isCut: walked.isCut,
      });
    },
  };
}

interface NodeFacts {
  readonly node: WalkNode;
  readonly rows: ReadonlyMap<string, NoteRow>;
  readonly contents: ReadonlyMap<string, NoteContent | null>;
}

async function readWords(
  tx: ReadTx<NotebookScope>,
  parts: Pick<NotebookParts, 'describeRecord' | 'readIsRetired'>,
  action: Parameters<NotebookParts['readIsRetired']>[1],
  facts: NodeFacts,
) {
  const subject = facts.node.subject;

  if (subject.type !== NOTE_SUBJECT_TYPE) {
    return {
      title: await parts.describeRecord(tx.wired, action, subject),
      isRetired: await parts.readIsRetired(tx.wired, action, subject),
      isPrivate: false,
    };
  }

  const row = facts.rows.get(subject.id);

  return {
    title: facts.contents.get(subject.id)?.title ?? null,
    isRetired: row?.isRetired === true,
    isPrivate: row?.isPrivate !== false,
  };
}
