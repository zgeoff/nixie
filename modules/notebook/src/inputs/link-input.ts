import { z } from 'zod';
import { noteFields } from './note-fields.ts';

const linkEnds = {
  fromNoteID: noteFields.noteID.describe('The note the link starts from, such as nte_4k2p.'),
  item: noteFields.item.optional(),
  to: noteFields.linkTarget,
  type: noteFields.linkType,
} as const;

export const unlinkInput = z.strictObject(linkEnds);
export const linkInput = z.strictObject({ ...linkEnds, reason: noteFields.reason.optional() });

export type UnlinkInput = z.infer<typeof unlinkInput>;

export type LinkInput = z.infer<typeof linkInput>;
