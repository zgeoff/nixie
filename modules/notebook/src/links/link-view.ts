import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { LINK_TYPES } from '../constants.ts';
import { noteIDSchema } from '../notes/to-note-id.ts';
import { subjectSchema } from './to-subject.ts';

// What each kind of link that a result shows has in common.
export const linkFields = {
  type: z.enum(LINK_TYPES),
  item: z.int().nullable(),
  reason: z.string().nullable(),

  // the reason can't be read, and the link still shows
  isReasonDamaged: z.literal(true).optional(),

  // it points at a forgotten note, which may have been private, and the user didn't ask for private
  isReasonHidden: z.literal(true).optional(),
} as const;

// A link of a note, with what it points at.
export const linkView = z.strictObject({
  ...linkFields,
  to: subjectSchema,

  // the title or the first words of what it points at, or null when it is gone or can't be read. A
  // message can quote anyone, so its words are marked as text from outside.
  title: field.outsideText().nullable(),
  isGone: z.boolean(),
  isPrivate: z.boolean(),
});

// A link to a note, with the note it starts from.
export const backlinkView = z.strictObject({
  ...linkFields,
  fromNoteID: noteIDSchema,
  title: field.outsideText().nullable(),
  isPrivate: z.boolean(),
});

export type LinkView = z.infer<typeof linkView>;

export type BacklinkView = z.infer<typeof backlinkView>;
