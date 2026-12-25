import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { readLinkLines } from '../../cards/read-link-lines.ts';
import { CHANGES_NOTES, LINKED_KIND, LINKS_TO_ROLE, NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { linkInput } from '../../inputs/link-input.ts';
import type { LinkInput } from '../../inputs/link-input.ts';
import { readLinkRefusal } from '../../links/read-link-refusal.ts';
import { readSameLink } from '../../links/read-same-link.ts';
import { readLinkReasons } from '../../reads/read-link-reasons.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { linkRefusal } from '../../refusals/note-refusals.ts';
import type { LinkRefusal } from '../../refusals/note-refusals.ts';
import type { LinksTable, NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const linkOutput = z.strictObject({
  kind: z.enum(['linked', 'replaced', 'unchanged']),

  // whether a note at either end is private, so the reason stays folded
  isPrivate: z.boolean(),
});

export function buildLink(
  parts: NotebookParts,
): Operation<NotebookScope, LinkInput, z.infer<typeof linkOutput>, LinkRefusal> {
  return {
    description:
      'Links a note, or one item of a checklist, to another note, a memory, a message or any other record that has an ID. Use it to record what a note rests on, replaces, disputes or belongs to. A link shows on both notes and makes no version. Linking the same two again with the same type replaces the reason. An ID written in the text of a note makes no link. To take a link away, use notebook_unlink.',
    input: linkInput,
    content: ['reason'],
    output: linkOutput,
    refusal: linkRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const row = await readNoteRow(tx, input.fromNoteID);
      const refusal = await readLinkRefusal(tx, parts, row, input);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.fromNoteID }, input.to],
    }),
    describe: async (input, tx) => ({
      sentence: 'Link a note',
      fields: await readLinkLines(tx, parts, input),
      approveLabel: 'Link',
    }),
    isPrivate: (_input, output) => output.isPrivate,
    apply: async (tx, input) => {
      const row = await readNoteRow(tx, input.fromNoteID);
      const refusal = await readLinkRefusal(tx, parts, row, input);

      if (row === null || refusal !== null) {
        return refuse(refusal ?? { kind: 'not-found' });
      }

      const target = await readTargetNote(tx, input.to);

      const isPrivate = row.isPrivate || target?.isPrivate === true;
      const reason = input.reason ?? null;

      const same = await readSameLink(tx, input);
      const isSame = await readHasReason(tx, same, reason);

      if (isSame) {
        return done({ kind: 'unchanged', isPrivate });
      }

      const from = { type: NOTE_SUBJECT_TYPE, id: row.noteID } as const;

      await tx.append({
        kind: LINKED_KIND,
        subject: from,
        clear: {
          item: input.item ?? null,
          to: { type: input.to.type, id: input.to.id },
          type: input.type,
        },
        payload: { reason },

        // Forgetting what the note links to leaves the link, which then reads as gone.
        copies: [],
        references: [{ role: LINKS_TO_ROLE, target: input.to }],
      });

      // A waiting part-of link was checked against the links before this one, which may close its loop.
      if (same === undefined && input.type === 'part-of') {
        await tx.withdrawQuestions(from);
        await tx.withdrawQuestions({ type: NOTE_SUBJECT_TYPE, id: input.to.id });
      }

      return done({ kind: same === undefined ? 'linked' : 'replaced', isPrivate });
    },
  };
}

function readTargetNote(tx: ReadTx<NotebookScope>, to: SubjectRef): Promise<NoteRow | null> {
  return to.type === NOTE_SUBJECT_TYPE ? readNoteRow(tx, to.id) : Promise.resolve(null);
}

// A reason that can't be read is replaced, even by no reason.
async function readHasReason(
  tx: ReadTx<NotebookScope>,
  link: LinksTable | undefined,
  reason: string | null,
): Promise<boolean> {
  if (link === undefined) {
    return false;
  }

  const reasons = await readLinkReasons(tx, [link]);

  const kept = reasons.get(link.event_id);

  return kept !== undefined && kept.isReasonDamaged !== true && kept.reason === reason;
}
