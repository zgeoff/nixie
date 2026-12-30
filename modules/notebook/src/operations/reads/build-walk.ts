import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE, READS_NOTES } from '../../constants.ts';
import { walkInput } from '../../inputs/walk-input.ts';
import type { WalkInput } from '../../inputs/walk-input.ts';
import { hiddenTarget, linkFields } from '../../links/link-view.ts';
import { readWalk } from '../../links/read-walk.ts';
import type { WalkNode } from '../../links/read-walk.ts';
import { subjectSchema, toSubject } from '../../links/to-subject.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readIsTargetHidden } from '../../reads/read-is-target-hidden.ts';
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

const walkedLink = z.strictObject({
  ...linkFields,
  fromNoteID: noteIDSchema,
  to: z.union([subjectSchema, hiddenTarget]),

  // the target can't be opened by this reader, so it shows no ID
  isHidden: z.literal(true).exactOptional(),
});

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
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.records.map((record) => record.subject.id),
      ),
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const all = await readNoteRows(tx, asker);

      const start = all.get(input.noteID);

      if (start === undefined) {
        return refuse({ kind: 'not-found' });
      }

      const walked = await readWalk(tx, {
        startID: start.noteID,
        hops: input.hops ?? 1,
        types: input.types,
        maxRecords: MAX_RECORDS,
        probeHidden: (subject) =>
          subject.type === NOTE_SUBJECT_TYPE && all.has(subject.id)
            ? Promise.resolve(false)
            : readIsTargetHidden(tx, parts, tx.action.actor, subject),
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
          type: link.type,

          // the reason of a link to a hidden record can quote it, so it stays back
          ...(walked.hidden.has(`${link.to_type}/${link.to_id}`)
            ? { to: { type: link.to_type }, isHidden: true as const, reason: null }
            : {
                to: toSubject({ type: link.to_type, id: link.to_id }),
                ...(reasons.get(link.event_id) ?? { reason: null }),
              }),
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
