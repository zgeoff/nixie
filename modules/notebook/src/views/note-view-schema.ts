import { meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { LINK_TYPES } from '../constants.ts';

export const noteIDSchema = meaning.id('notebook.note');

const linkTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('note'), noteID: noteIDSchema }),
  z.strictObject({ kind: z.literal('event'), eventID: z.string() }),
]);

const linkViewSchema = z.strictObject({
  linkID: z.string(),
  fromNoteID: noteIDSchema,
  to: linkTargetSchema,

  // the note the link points at, or the note that owns the event it cites
  toNoteID: noteIDSchema.nullable(),
  type: z.enum(LINK_TYPES),
  reason: z.string().nullable(),
  atMs: meaning.time(),
});

export const noteViewSchema = z.strictObject({
  noteID: noteIDSchema,
  shortID: z.string(),
  state: z.enum(['active', 'retired']),
  version: z.int(),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  isPrivate: z.boolean(),
  createdAtMs: meaning.time(),
  editedAtMs: meaning.time(),
  retiredAtMs: meaning.time().nullable(),
  links: z.array(linkViewSchema),
  linkedFrom: z.array(linkViewSchema),
});

// Only the assistant sees a forgotten note, because nothing left says whether it was private.
export const forgottenNoteViewSchema = z.strictObject({
  noteID: noteIDSchema,
  shortID: z.string(),
  state: z.literal('forgotten'),
  version: z.int(),
  createdAtMs: meaning.time(),
  editedAtMs: meaning.time(),

  // null when the note was forgotten before an import, at a time the source did not keep
  forgottenAtMs: meaning.time().nullable(),
});

export const noteSummarySchema = z.strictObject({
  noteID: noteIDSchema,
  shortID: z.string(),
  state: z.enum(['active', 'retired', 'forgotten']),
  version: z.int(),
  title: z.string().nullable(),
  tags: z.array(z.string()),
  isPrivate: z.boolean(),
  editedAtMs: meaning.time(),
});

// A version whose text the reader may see, or one of a forgotten note, which keeps its number, time
// and author with no content.
export const versionViewSchema = z.strictObject({
  version: z.int(),
  eventID: z.string(),
  atMs: meaning.time(),
  actorID: z.string(),
  isPrivate: z.boolean(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  tags: z.array(z.string()).nullable(),
});

// A version written while the note was private, read by anyone but the assistant: its number, time
// and author only.
export const hiddenVersionViewSchema = z.strictObject({
  version: z.int(),
  atMs: meaning.time(),
  actorID: z.string(),
});

export type LinkView = z.infer<typeof linkViewSchema>;

export type NoteView = z.infer<typeof noteViewSchema>;

export type ForgottenNoteView = z.infer<typeof forgottenNoteViewSchema>;

export type NoteSummary = z.infer<typeof noteSummarySchema>;

export type VersionView = z.infer<typeof versionViewSchema>;

export type HiddenVersionView = z.infer<typeof hiddenVersionViewSchema>;
