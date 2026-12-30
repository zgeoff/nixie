import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readLinkLines } from '../../cards/read-link-lines.ts';
import { CHANGES_NOTES, LINKS_TO_ROLE, NOTE_SUBJECT_TYPE, UNLINKED_KIND } from '../../constants.ts';
import { unlinkInput } from '../../inputs/link-input.ts';
import type { UnlinkInput } from '../../inputs/link-input.ts';
import { readNamedLink } from '../../links/read-named-link.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readIsTargetHidden } from '../../reads/read-is-target-hidden.ts';
import { readNote } from '../../reads/read-note.ts';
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
      'Takes a link from a note away, one with the same item, target and type. Use it for a link that no longer holds, and for one that notebook_list_broken_links shows. Both notes stay. When the note has no such link, it returns unchanged. To change the reason of a link, use notebook_link again.',
    input: unlinkInput,
    content: [],
    output: unlinkOutput,
    refusal: noteRefusals.notFound,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.fromNoteID, asker);

      return note === null ? refuse({ kind: 'not-found' }) : undefined;
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.fromNoteID }],
    }),
    describe: async (input, tx) => {
      const link = await readNamedLink(tx, parts, input);

      const to = link === undefined ? null : { type: link.to_type, id: link.to_id };

      return {
        sentence: 'Take a link away from a note',
        fields: await readLinkLines(tx, parts, { ...input, to }),
        approveLabel: 'Unlink',
      };
    },
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.fromNoteID, asker);

      if (note === null) {
        return refuse({ kind: 'not-found' });
      }

      const link = await readNamedLink(tx, parts, input);

      if (link === undefined) {
        return done({ kind: 'unchanged' });
      }

      const to = { type: link.to_type, id: link.to_id };

      // a link to a record out of reach answers as no link, so the answer says nothing of the target
      const isHidden = await readIsTargetHidden(tx, parts, tx.action.actor, to);

      if (isHidden) {
        return done({ kind: 'unchanged' });
      }

      await tx.append({
        kind: UNLINKED_KIND,
        subject: { type: NOTE_SUBJECT_TYPE, id: note.row.noteID },
        clear: { item: link.item, to, type: link.type },
        references: [{ role: LINKS_TO_ROLE, target: to }],
      });

      return done({ kind: 'unlinked' });
    },
  };
}
