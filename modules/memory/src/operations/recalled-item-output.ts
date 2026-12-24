import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { OUTSIDE_LABELS, OWN_LABELS } from './constants.ts';

export const shownSourceOutput = z.object({
  source: field.subject(),
  isForgotten: z.boolean(),

  // what the source is, in words, or null when nixie has none to show
  words: z.string().nullable(),
});

// The words of a source of an item from elsewhere, which may be a message that the user pasted.
const outsideSource = shownSourceOutput.extend({ words: field.outsideText().nullable() });
const writtenBy = z.enum(['owner', 'assistant']);

// The words of an item from other sources reach the assistant marked as text from outside nixie.
const ownVersionWords = {
  provenance: z.literal('owner'),
  text: z.string().nullable(),
  gist: z.string().nullable(),
  topic: z.string().nullable(),
  quote: z.string().optional(),
  sources: z.array(shownSourceOutput),
};

const outsideVersionWords = {
  provenance: z.literal('untrusted'),
  text: field.outsideText().nullable(),
  gist: field.outsideText().nullable(),
  topic: field.outsideText().nullable(),
  quote: field.outsideText().optional(),
  sources: z.array(outsideSource),
};

const keptVersion = z.object({
  version: z.int(),
  isRemoved: z.literal(false),
  atMs: field.time(),
  actorID: z.string(),
  untilMs: field.time().nullable(),
  writtenBy: writtenBy.nullable(),
  threadID: field.id('threads.thread').nullable(),
  model: z.string().nullable(),

  // the version that came after it, or null for the one in use
  replacedBy: z.int().nullable(),
});

const removedVersion = z.object({ version: z.int(), isRemoved: z.literal(true) });
const itemSearch = z.object({ score: z.number().optional(), similarity: z.number().optional() });

const historyOutput = z.array(
  z.union([
    keptVersion.extend(ownVersionWords),
    keptVersion.extend(outsideVersionWords),
    removedVersion,
  ]),
);

const recalledItem = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),

  // the last version that changed the text or the end time
  wordsVersion: z.int(),
  state: z.enum(['active', 'retired']),
  subject: z.enum(['owner', 'shared', 'self']),
  isPinned: z.boolean(),
  untilMs: field.time().nullable(),
  createdAtMs: field.time(),
  editedAtMs: field.time(),

  // who wrote the words, on which thread and with which model
  writtenBy,
  threadID: field.id('threads.thread').nullable(),
  model: z.string().nullable(),

  // how often the item came up, in words
  usage: z.string(),
  search: itemSearch.optional(),
  history: historyOutput.optional(),

  // the oldest versions that a long history leaves out
  historyLeftOut: z.int().optional(),
});

const ownTriggers = z.array(z.string());
const outsideTriggers = z.array(field.outsideText());
const ownSources = z.array(shownSourceOutput);
const outsideSources = z.array(outsideSource);

export const recalledItemOutput = z.discriminatedUnion('provenance', [
  recalledItem.extend({
    ...OWN_LABELS,
    text: z.string(),
    triggers: ownTriggers,
    sources: ownSources,

    // what was said when an older item came up
    quote: z.string().optional(),
  }),
  recalledItem.extend({
    ...OUTSIDE_LABELS,
    text: field.outsideText(),
    triggers: outsideTriggers,
    sources: outsideSources,
    quote: field.outsideText().optional(),
  }),
]);

export type ShownSource = z.infer<typeof shownSourceOutput>;

export type RecalledItem = z.infer<typeof recalledItemOutput>;

export type ItemSearch = z.infer<typeof itemSearch>;

export type HistoryVersion = z.infer<typeof historyOutput>[number];

export const searchModeOutput = z.enum(['keyword', 'hybrid']);
export const searchFallbackOutput = z.enum(['rebuilding', 'encoder-failed']);
