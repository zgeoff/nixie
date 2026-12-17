import { meaning } from '@heynixie/kernel';
import { z } from 'zod';

export const shownSourceOutput = z.object({ source: meaning.subject(), isForgotten: z.boolean() });

const keptVersion = z.object({
  version: z.int(),
  isRemoved: z.literal(false),
  atMs: meaning.time(),
  actorID: z.string(),
  text: z.string().nullable(),
});

const removedVersion = z.object({ version: z.int(), isRemoved: z.literal(true) });
const itemSearch = z.object({ score: z.number().optional(), similarity: z.number().optional() });
const historyOutput = z.array(z.union([keptVersion, removedVersion]));

export const recalledItemOutput = z.object({
  itemID: meaning.id('memory.item'),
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
  untilMs: meaning.time().nullable(),
  createdAtMs: meaning.time(),
  editedAtMs: meaning.time(),
  sources: z.array(shownSourceOutput),
  search: itemSearch.optional(),
  history: historyOutput.optional(),
});

export type ShownSource = z.infer<typeof shownSourceOutput>;

export type RecalledItem = z.infer<typeof recalledItemOutput>;

export type ItemSearch = z.infer<typeof itemSearch>;

export type HistoryVersion = z.infer<typeof historyOutput>[number];

export const searchModeOutput = z.enum(['keyword', 'hybrid']);
export const searchFallbackOutput = z.enum(['rebuilding', 'encoder-failed']);
