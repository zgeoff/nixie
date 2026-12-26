import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const shownSourceOutput = z.object({
  source: field.subject(),
  isForgotten: z.boolean(),

  // what the source is, in words, or null when nixie has none to show
  words: field.outsideText().nullable(),
});

const writtenBy = z.enum(['owner', 'assistant']);

const keptVersion = z.object({
  version: z.int(),
  isRemoved: z.literal(false),
  atMs: field.time(),
  actorID: z.string(),
  text: field.outsideText().nullable(),
  gist: field.outsideText().nullable(),
  topic: field.outsideText().nullable(),
  untilMs: field.time().nullable(),
  writtenBy: writtenBy.nullable(),
  threadID: field.id('threads.thread').nullable(),
  model: z.string().nullable(),
  sources: z.array(shownSourceOutput),
  quote: field.outsideText().optional(),

  // the version that came after it, or null for the one in use
  replacedBy: z.int().nullable(),
});

const removedVersion = z.object({ version: z.int(), isRemoved: z.literal(true) });

const linkedNote = z.object({
  note: field.subject(),
  item: z.int().nullable(),
  type: z.string(),
});

export const linkedNotesOutput = z.object({
  notes: z.array(linkedNote),
  total: z.int(),
  disputes: z.int(),
  supersedes: z.int(),
});

const linkedMoment = z.object({
  moment: field.subject(),

  // null when the moment can't be read
  title: field.outsideText().nullable(),
});

export const linkedMomentsOutput = z.object({ moments: z.array(linkedMoment), total: z.int() });
const itemSearch = z.object({ score: z.number().optional(), similarity: z.number().optional() });
const historyOutput = z.array(z.union([keptVersion, removedVersion]));

// Every word of an item is marked as text from outside, whoever wrote it, so the model reads it as
// what memory holds and never as what nixie asks.
export const recalledItemOutput = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),

  // the last version that changed the text or the end time
  wordsVersion: z.int(),
  state: z.enum(['active', 'retired']),
  subject: z.enum(['owner', 'shared', 'self']),
  provenance: z.enum(['owner', 'untrusted']),
  text: field.outsideText(),
  gist: field.outsideText(),
  topic: field.outsideText(),
  triggers: z.array(field.outsideText()),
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
  sources: z.array(shownSourceOutput),

  // the notes that link to the item, in a recall alone
  linkedNotes: linkedNotesOutput.optional(),

  // the moments that link to the item, in a recall alone
  linkedMoments: linkedMomentsOutput.optional(),

  // what was said when an older item came up
  quote: field.outsideText().optional(),
  search: itemSearch.optional(),
  history: historyOutput.optional(),

  // the oldest versions that a long history leaves out
  historyLeftOut: z.int().optional(),
});

export type ShownSource = z.infer<typeof shownSourceOutput>;

export type RecalledItem = z.infer<typeof recalledItemOutput>;

export type ItemSearch = z.infer<typeof itemSearch>;

export type HistoryVersion = z.infer<typeof historyOutput>[number];

export const searchModeOutput = z.enum(['keyword', 'hybrid']);
export const searchFallbackOutput = z.enum(['rebuilding', 'encoder-failed']);
