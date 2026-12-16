import { z } from 'zod';
import { called } from '../signed-in.ts';

const itemRefSchema = z.string().min(1).max(200);
const versionSchema = z.int().positive();
const notFound = { NOT_FOUND: { message: 'No memory item has this ID' } };

const changeErrors = {
  ...notFound,
  STALE_VERSION: { message: 'The memory item has moved past that version' },
  WRONG_STATE: { message: 'The memory item is not in a state that change takes' },
  PINNED_CORE_FULL: { message: 'The pin takes the pinned core past its budget' },

  // A restore of an item whose end time has passed; reason is memory's own advice.
  UNTIL_PASSED: {
    message: 'The memory item has passed its end time',
    data: z.object({ reason: z.string() }),
  },
};

const changeInputSchema = z.object({ item: itemRefSchema, version: versionSchema });
const changedSchema = z.object({ itemID: z.string(), version: versionSchema });
const sourceSchema = z.object({ eventID: z.string(), isForgotten: z.boolean() });

// subject self is the assistant's own; provenance owner means the owner wrote it.
const itemSchema = z.object({
  itemID: z.string(),
  shortID: z.string(),
  version: versionSchema,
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
});

const historySchema = z.discriminatedUnion('isRemoved', [
  z.object({
    isRemoved: z.literal(false),
    version: versionSchema,
    atMs: z.int(),
    author: z.enum(['owner', 'assistant', 'system', 'unknown']),
    text: z.string().nullable(),
  }),
  z.object({ isRemoved: z.literal(true), version: versionSchema }),
]);

const searchModeSchema = z.enum(['keyword', 'hybrid']);
const foundItemSchema = itemSchema.extend({ score: z.number().optional() });

const noticeSchema = z.object({
  noticeID: z.string(),
  atMs: z.int(),
  actor: z.enum(['owner', 'assistant', 'system', 'unknown']),
  itemID: z.string(),
  shortID: z.string(),
  change: z.enum(['remembered', 'edited', 'retired', 'restored', 'pinned', 'unpinned']),
  version: versionSchema,
  text: z.string().nullable(),
  state: z.enum(['active', 'retired']),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

export const memoryContract = {
  // Finds active items only: memory's search holds no retired item. Read a retired item by its ID.
  // fallback names why a hybrid search ran on keywords alone, or why some items could only match
  // on keywords.
  find: called
    .input(
      z.object({
        query: z.string().min(1).max(500),
        limit: z.int().min(1).max(100).optional(),
      }),
    )
    .output(
      z.object({
        items: z.array(foundItemSchema),
        searchMode: searchModeSchema,
        fallback: z.enum(['rebuilding', 'encoder-failed']).nullable(),
      }),
    ),

  read: called
    .errors(notFound)
    .input(z.object({ item: itemRefSchema }))
    .output(itemSchema.extend({ history: z.array(historySchema) })),

  retire: called.errors(changeErrors).input(changeInputSchema).output(changedSchema),
  restore: called.errors(changeErrors).input(changeInputSchema).output(changedSchema),

  pin: called
    .errors(changeErrors)
    .input(changeInputSchema.extend({ isPinned: z.boolean() }))
    .output(changedSchema),

  forget: called
    .errors(changeErrors)
    .input(changeInputSchema)
    .output(z.object({ itemID: z.string() })),

  // Changes someone other than the owner made, newest first. text is the item's words at that
  // version, or null once they are gone. undo says whether memory.undo would reverse the change.
  notices: called
    .input(z.object({ limit: z.int().min(1).max(100).optional() }))
    .output(z.object({ notices: z.array(noticeSchema) })),

  // Reverses a notice's change while it is still the item's newest. A changed item answers
  // STALE_VERSION; an undone notice answers the item as it is.
  undo: called
    .errors(changeErrors)
    .input(z.object({ notice: z.string().min(1).max(200) }))
    .output(changedSchema),
};
