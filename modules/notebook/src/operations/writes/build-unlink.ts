import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readLinkLines } from '../../cards/read-link-lines.ts';
import { CHANGES_NOTES, LINKS_TO_ROLE, NOTE_SUBJECT_TYPE, UNLINKED_KIND } from '../../constants.ts';
import { unlinkInput } from '../../inputs/link-input.ts';
import type { UnlinkInput } from '../../inputs/link-input.ts';
import { readSameLink } from '../../links/read-same-link.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const unlinkOutput = z.strictObject({ kind: z.enum(['unlinked', 'unchanged']) });

// It asks nothing of the target, so a link to something forgotten can go.
export function buildUnlink(
  parts: NotebookParts,
): Operation<
  NotebookScope,
  UnlinkInput,
  z.infer<typeof unlinkOutput>,
  z.infer<typeof noteRefusals.notFound>
> {
  return {
    description:
      'Takes a link from a note away, one with the same item, target and type. Use it for a link that no longer holds, and for one that notebook_list_broken_links shows. Both notes stay. To change the reason of a link, use notebook_link again.',
    input: unlinkInput,
    content: [],
    output: unlinkOutput,
    refusal: noteRefusals.notFound,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) =>
      (await readNoteRow(tx, input.fromNoteID)) === null
        ? refuse({ kind: 'not-found' })
        : undefined,
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.fromNoteID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Take a link away from a note',
      fields: await readLinkLines(tx, parts, input),
      approveLabel: 'Unlink',
    }),
    apply: async (tx, input) => {
      const row = await readNoteRow(tx, input.fromNoteID);

      if (row === null) {
        return refuse({ kind: 'not-found' });
      }

      if ((await readSameLink(tx, input)) === undefined) {
        return done({ kind: 'unchanged' });
      }

      await tx.append({
        kind: UNLINKED_KIND,
        subject: { type: NOTE_SUBJECT_TYPE, id: row.noteID },
        clear: {
          item: input.item ?? null,
          to: { type: input.to.type, id: input.to.id },
          type: input.type,
        },
        references: [{ role: LINKS_TO_ROLE, target: input.to }],
      });

      return done({ kind: 'unlinked' });
    },
  };
}
