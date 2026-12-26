import { z } from 'zod';
import { noteFields } from './note-fields.ts';

const linkStart = {
  fromNoteID: noteFields.noteID.describe('The note the link starts from, such as nte_4k2p.'),
  item: noteFields.item.optional(),
} as const;

// The target is the ID as the assistant reads it, because an ID that nixie looks up finds nothing
// once its record is forgotten.
export const unlinkInput = z.strictObject({
  ...linkStart,
  to: noteFields.unlinkTarget,
  type: noteFields.linkType,
});

export const linkInput = z.strictObject({
  ...linkStart,
  to: noteFields.linkTarget,
  type: noteFields.linkType,
  reason: noteFields.reason.optional(),
});

export type UnlinkInput = z.infer<typeof unlinkInput>;

export type LinkInput = z.infer<typeof linkInput>;
