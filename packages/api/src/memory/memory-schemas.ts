import { z } from 'zod';

// The shapes memory's operations answer, read at the port, so a change there fails loudly here.
const sourceSchema = z.object({ eventID: z.string(), isForgotten: z.boolean() });

const keptVersionSchema = z.object({
  version: z.int(),
  isRemoved: z.literal(false),
  atMs: z.int(),
  actorID: z.string(),
  text: z.string().nullable(),
});

const removedVersionSchema = z.object({ version: z.int(), isRemoved: z.literal(true) });
const historySchema = z.discriminatedUnion('isRemoved', [keptVersionSchema, removedVersionSchema]);
const searchSchema = z.object({ score: z.number().optional() });

const itemSchema = z.object({
  itemID: z.string(),
  shortID: z.string(),
  version: z.int(),
  state: z.enum(['active', 'retired']),
  subject: z.enum(['owner', 'shared', 'self']),
  provenance: z.enum(['owner', 'untrusted']),
  text: z.string(),
  gist: z.string(),
  topic: z.string(),
  triggers: z.array(z.string()),
  isPinned: z.boolean(),
  untilMs: z.int().nullable(),
  createdAtMs: z.int(),
  editedAtMs: z.int(),
  sources: z.array(sourceSchema),
  search: searchSchema.optional(),
  history: z.array(historySchema).optional(),
});

const refusedSchema = z.object({
  kind: z.literal('refused'),
  code: z.enum([
    'NOT_FOUND',
    'STALE_VERSION',
    'UNKNOWN_EVENT',
    'TEXT_TOO_LONG',
    'INVISIBLE_CHARACTER',
    'UNTIL_PASSED',
    'PINNED_CORE_FULL',
    'NOT_ACTIVE',
    'NOT_RETIRED',
  ]),
  message: z.string(),
});

const writtenSchema = z.object({
  kind: z.literal('written'),
  itemID: z.string(),
  version: z.int(),
});

const forgottenSchema = z.object({ kind: z.literal('forgotten'), itemID: z.string() });
const changeSchema = z.enum(['remembered', 'edited', 'retired', 'restored', 'pinned', 'unpinned']);

const noticeSchema = z.object({
  noticeID: z.string(),
  atMs: z.int(),
  actorID: z.string(),
  itemID: z.string(),
  shortID: z.string(),
  change: changeSchema,
  version: z.int(),
  text: z.string().nullable(),
  state: z.enum(['active', 'retired']),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

export const MEMORY_SCHEMAS = {
  recalled: z.object({
    items: z.array(itemSchema),
    missing: z.array(z.string()),
    searchMode: z.enum(['keyword', 'hybrid']).optional(),
    fallback: z.enum(['rebuilding', 'encoder-failed']).optional(),
  }),
  written: z.discriminatedUnion('kind', [writtenSchema, refusedSchema]),
  forgotten: z.discriminatedUnion('kind', [forgottenSchema, refusedSchema]),
  notices: z.object({ kind: z.literal('notices'), notices: z.array(noticeSchema) }),
};

export type PortItem = z.output<typeof itemSchema>;

export type PortRefused = z.output<typeof refusedSchema>;
