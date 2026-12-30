import { field } from '@heynixie/kernel';
import { heldItemFields } from '@heynixie/versions';
import { z } from 'zod';

export const shownSourceOutput = z.object({
  // null for a source that the reader can't open, which shows its type alone
  source: field.subject().nullable(),
  hiddenType: z.string().exactOptional(),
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

// when an actor retired or restored the item, or its end time retired it
const stateChange = z.object({
  kind: z.enum(['retired', 'restored', 'lapsed']),
  version: z.int(),
  atMs: field.time(),
  actorID: z.string(),
});

const linkedNote = z.object({
  note: field.subject(),

  // null for a note that won't open
  title: field.outsideText().nullable(),
  item: z.int().nullable(),
  type: z.string(),
});

// how many notes dispute the item, and how many replace it
export const linkCountsOutput = z.object({ disputes: z.int(), supersedes: z.int() });

export const linkedNotesOutput = z.object({
  notes: z.array(linkedNote),
  total: z.int(),
  ...linkCountsOutput.shape,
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
  ...heldItemFields,

  // the name of the agent that a note about itself is about, when that isn't you
  about: z.string().exactOptional(),
  provenance: z.enum(['owner', 'untrusted']),
  text: field.outsideText(),
  gist: field.outsideText(),
  topic: field.outsideText(),
  triggers: z.array(field.outsideText()),
  untilMs: field.time().nullable(),
  createdAtMs: field.time(),

  // when the text or the end time was last edited, or when the item was written
  editedAtMs: field.time(),

  // who wrote the words, on which thread and with which model
  writtenBy,

  // the name of the agent that wrote the words, when that isn't you
  writerName: z.string().exactOptional(),
  threadID: field.id('threads.thread').nullable(),
  model: z.string().nullable(),

  // whether the owner approved the words on a card
  isApproved: z.boolean(),

  // how often the item came up, in words
  usage: z.string(),
  sources: z.array(shownSourceOutput),

  // the notes that link to the item, in a recall alone
  linkedNotes: linkedNotesOutput.optional(),

  // the notes that argue with the item, in a turn's context alone
  linkCounts: linkCountsOutput.optional(),

  // the moments that link to the item, in a recall alone
  linkedMoments: linkedMomentsOutput.optional(),

  // what was said when an older item came up
  quote: field.outsideText().optional(),
  search: itemSearch.optional(),
  history: historyOutput.optional(),

  // beside the history, oldest first
  stateChanges: z.array(stateChange).optional(),

  // the oldest versions that a long history leaves out
  historyLeftOut: z.int().optional(),
});

export type ShownSource = z.infer<typeof shownSourceOutput>;

export type RecalledItem = z.infer<typeof recalledItemOutput>;

export type ItemSearch = z.infer<typeof itemSearch>;

export type HistoryVersion = z.infer<typeof historyOutput>[number];

export type StateChange = z.infer<typeof stateChange>;

export const searchModeOutput = z.enum(['keyword', 'hybrid']);
export const searchFallbackOutput = z.enum(['rebuilding', 'encoder-failed']);
