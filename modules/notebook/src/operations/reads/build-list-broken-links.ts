import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { BROKEN_LINKS_SHOWN, READS_NOTES } from '../../constants.ts';
import { brokenLinksInput } from '../../inputs/broken-links-input.ts';
import type { BrokenLinksInput } from '../../inputs/broken-links-input.ts';
import { hasPrivateWords } from '../../links/has-private-words.ts';
import { linkFields } from '../../links/link-view.ts';
import { subjectSchema, toSubject } from '../../links/to-subject.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { hideGoneNoteReason } from '../../reads/hide-gone-note-reason.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readLinkReasons } from '../../reads/read-link-reasons.ts';
import type { LinkReason } from '../../reads/read-link-reasons.ts';
import { readLinks } from '../../reads/read-links.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import type {
  LinksTable,
  NoteContent,
  NoteRow,
  NotebookParts,
  NotebookScope,
} from '../../types.ts';

const brokenLink = z.strictObject({
  ...linkFields,
  fromNoteID: noteIDSchema,

  // the title of the note
  title: z.string(),
  editedAtMs: field.time(),
  isPrivate: z.boolean(),
  to: subjectSchema,
});

const brokenLinksOutput = z.strictObject({ links: z.array(brokenLink), total: z.int() });

type BrokenLinksOutput = z.infer<typeof brokenLinksOutput>;

export function buildListBrokenLinks(
  parts: NotebookParts,
): Operation<NotebookScope, BrokenLinksInput, BrokenLinksOutput> {
  return {
    description:
      'Lists the links in your notebook whose target was forgotten, up to 50, and how many there are. The links of the note edited longest ago come first. Use it to tidy the notebook. Take each one away with notebook_unlink, or link the note to something else.',
    input: brokenLinksInput,
    content: [],
    output: brokenLinksOutput,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'List broken links', fields: [] }),
    isPrivate: (_input, output) =>
      output.links.some((link) => hasPrivateWords({ isPrivate: link.isPrivate, gone: link.to })),
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.links.map((link) => link.fromNoteID),
      ),
    apply: async (tx, input) => {
      const reader = buildReader(parts, tx.action, input.showPrivate);

      const rows = await readNoteRows(tx);
      const links = await readLinks(tx);

      const shown = links.flatMap((link) => {
        const row = rows.get(link.from_id);

        return row === undefined || !isNoteShown(reader, row) ? [] : [{ link, row }];
      });

      const gone = await readGoneTargets(
        tx,
        shown.map((entry) => entry.link),
      );

      const atGone = shown.filter((entry) => gone.has(toTargetKey(entry.link)));

      const contents = await readNoteContents(tx, [
        ...new Set(atGone.map((entry) => entry.row.noteID)),
      ]);

      // A note that can't be read is unknown, so its links stay out. The sort keeps the order of links
      // that start at the same note.
      const broken = atGone
        .flatMap((entry) => {
          const content = contents.get(entry.row.noteID) ?? null;

          return content === null ? [] : [{ ...entry, content }];
        })
        .toSorted((left, right) => left.row.editedAtMs - right.row.editedAtMs);

      const page = broken.slice(0, BROKEN_LINKS_SHOWN);

      const reasons = await readLinkReasons(
        tx,
        page.map((entry) => entry.link),
      );

      return done({
        links: page.map((entry) =>
          buildBrokenLink(
            entry,
            hideGoneNoteReason(reader, rows, entry.link, reasons.get(entry.link.event_id)),
          ),
        ),
        total: broken.length,
      });
    },
  };
}

async function readGoneTargets(
  tx: ReadTx<NotebookScope>,
  links: readonly LinksTable[],
): Promise<ReadonlySet<string>> {
  const targets = new Map(links.map((link) => [toTargetKey(link), link]));
  const gone = new Set<string>();

  for (const [key, link] of targets) {
    if ((await tx.readSubjectState({ type: link.to_type, id: link.to_id })) !== 'present') {
      gone.add(key);
    }
  }

  return gone;
}

function toTargetKey(link: LinksTable): string {
  return `${link.to_type}/${link.to_id}`;
}

interface BrokenEntry {
  readonly link: LinksTable;
  readonly row: NoteRow;
  readonly content: NoteContent;
}

function buildBrokenLink(entry: BrokenEntry, reason: LinkReason): z.infer<typeof brokenLink> {
  const link = entry.link;
  const row = entry.row;

  return {
    ...reason,
    fromNoteID: toNoteID(row.noteID),
    title: entry.content.title,
    editedAtMs: row.editedAtMs,
    isPrivate: row.isPrivate,
    to: toSubject({ type: link.to_type, id: link.to_id }),
    type: link.type,
    item: link.item,
  };
}
