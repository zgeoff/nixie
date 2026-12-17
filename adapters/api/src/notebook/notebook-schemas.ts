import { z } from 'zod';

// The shapes notebook's operations answer an owner, read at the port, so a change there fails
// loudly here. The owner never gets a private or forgotten note.
const summarySchema = z.object({
  noteID: z.string(),
  shortID: z.string().nullable(),
  state: z.enum(['active', 'retired']),
  version: z.int(),
  title: z.string(),
  tags: z.array(z.string()),
  editedAtMs: z.int(),
});

const noteTargetSchema = z.object({ kind: z.literal('note'), noteID: z.string() });
const eventTargetSchema = z.object({ kind: z.literal('event'), eventID: z.string() });

const linkSchema = z.object({
  linkID: z.string(),
  fromNoteID: z.string(),
  to: z.discriminatedUnion('kind', [noteTargetSchema, eventTargetSchema]),
  type: z.enum(['related', 'cites', 'part-of', 'supersedes', 'disputes']),
  reason: z.string().nullable(),
  atMs: z.int(),
});

const noteSchema = summarySchema.extend({
  body: z.string(),
  createdAtMs: z.int(),
  retiredAtMs: z.int().nullable(),
  links: z.array(linkSchema),
  linkedFrom: z.array(linkSchema),
});

const shownVersionSchema = z.object({
  version: z.int(),
  eventID: z.string(),
  atMs: z.int(),
  actorID: z.string(),
  title: z.string().nullable(),
  body: z.string().nullable(),
  tags: z.array(z.string()).nullable(),
});

const hiddenVersionSchema = z.strictObject({
  version: z.int(),
  atMs: z.int(),
  actorID: z.string(),
});

const notFoundSchema = z.object({ kind: z.literal('not-found') });
const anyVersionSchema = z.union([hiddenVersionSchema, shownVersionSchema]);
const foundNoteSchema = z.object({ kind: z.literal('found'), note: noteSchema });

const foundVersionsSchema = z.object({
  kind: z.literal('found'),
  versions: z.array(anyVersionSchema),
});

export const NOTEBOOK_SCHEMAS = {
  summaries: z.array(summarySchema),
  read: z.discriminatedUnion('kind', [foundNoteSchema, notFoundSchema]),
  versions: z.discriminatedUnion('kind', [foundVersionsSchema, notFoundSchema]),
  forget: z.object({ kind: z.enum(['forgotten', 'stale', 'not-found']) }),
};

export type PortLink = z.output<typeof linkSchema>;

export type PortVersion = z.output<typeof anyVersionSchema>;
