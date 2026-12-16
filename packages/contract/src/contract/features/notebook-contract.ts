import { z } from 'zod';
import { called } from '../signed-in.ts';

const noteIDSchema = z.string().min(1).max(200);
const roleSchema = z.enum(['owner', 'assistant', 'system', 'unknown']);
const tagsSchema = z.array(z.string());
const linkTypeSchema = z.enum(['related', 'cites', 'part-of', 'supersedes', 'disputes']);
const notFound = { NOT_FOUND: { message: 'No note the owner may read has this ID' } };

// A private note is the assistant's: the owner reads it as missing, so no procedure shows one.
const noteSummarySchema = z.object({
  noteID: z.string(),
  shortID: z.string().nullable(),
  state: z.enum(['active', 'retired']),
  version: z.int().positive(),
  title: z.string(),
  tags: z.array(z.string()),
  editedAtMs: z.int(),
});

const linkSchema = z.object({
  linkID: z.string(),
  fromNoteID: z.string(),
  to: z.object({ kind: z.enum(['note', 'event']), id: z.string() }),
  type: linkTypeSchema,
  reason: z.string().nullable(),
  atMs: z.int(),
});

const noteSchema = noteSummarySchema.extend({
  body: z.string(),
  createdAtMs: z.int(),
  retiredAtMs: z.int().nullable(),
  links: z.array(linkSchema),
  linkedFrom: z.array(linkSchema),
});

// A version written while the note was private shows its number, time and author, and no words.
const versionSchema = z.discriminatedUnion('hidden', [
  z.object({
    hidden: z.literal(false),
    version: z.int().positive(),
    atMs: z.int(),
    author: roleSchema,
    title: z.string().nullable(),
    body: z.string().nullable(),
    tags: tagsSchema.nullable(),
  }),
  z.object({
    hidden: z.literal(true),
    version: z.int().positive(),
    atMs: z.int(),
    author: roleSchema,
  }),
]);

export const notebookContract = {
  // query matches the title, body and tags without regard to case. next is the after of the next
  // page, null on the last.
  list: called
    .input(
      z.object({
        query: z.string().min(1).max(500).optional(),
        tag: z.string().min(1).max(40).optional(),
        include: z.enum(['current', 'all']).optional(),
        after: z.string().min(1).max(300).optional(),
        limit: z.int().min(1).max(100).optional(),
      }),
    )
    .output(z.object({ notes: z.array(noteSummarySchema), next: z.string().nullable() })),

  read: called
    .errors(notFound)
    .input(z.object({ noteID: noteIDSchema }))
    .output(noteSchema),

  versions: called
    .errors(notFound)
    .input(z.object({ noteID: noteIDSchema }))
    .output(z.object({ versions: z.array(versionSchema) })),

  // Forgets the note only at the version the owner read, as v1 did, so nothing written since is
  // erased unseen. The owner never sees a forgotten note, so a repeat after a forget that worked
  // answers NOT_FOUND.
  forget: called
    .errors({ ...notFound, STALE_VERSION: { message: 'The note has moved past that version' } })
    .input(z.object({ noteID: noteIDSchema, version: z.int().positive() }))
    .output(z.object({ state: z.literal('forgotten') })),
};
