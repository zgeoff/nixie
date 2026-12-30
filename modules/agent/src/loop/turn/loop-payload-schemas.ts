import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { LOOP_KINDS } from '../constants.ts';
import { KEPT_FILES_SCHEMA } from '../state/kept-files-schema.ts';

const words = z.object({ text: z.string() });
const changed = z.object({ operation: z.string(), text: z.string() });

const pasted = z.array(
  z.object({ start: z.number(), end: z.number(), source: z.enum(['pasted', 'dropped']) }),
);

// The author, the zone and the device are the message's own, and a wake's text has none.
const input = z.object({
  text: z.string(),
  from: z.string().exactOptional(),
  sender: z.string().exactOptional(),
  zone: z.string().exactOptional(),
  session: z.string().exactOptional(),
  writtenAtMs: z.number().exactOptional(),
  changed: changed.exactOptional(),
  isSpoken: z.literal(true).exactOptional(),
  pasted: pasted.exactOptional(),
});

const jsonObject = z.custom<JsonObject>((value) => isRecord(value) && !Array.isArray(value));
const catalog = z.object({ text: z.string(), names: z.array(z.string()) });

const toolSpec = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: jsonObject,
  catalog: catalog.exactOptional(),
});

const statusLines = z.array(z.string());

const toolGroup = z.object({
  name: z.string(),
  about: z.string().nullable(),
  isFromOutside: z.boolean(),
  waiting: z.array(z.string()),
});

// Takes the place of a list that isn't one, so what stands beside it still reads.
const unreadable = z.unknown().transform(() => []);

const promptVersion = z.object({
  prompt: z.string(),
  itemID: z.string().nullable(),
  version: z.int(),
});

const otherAgents = z.array(z.object({ id: z.string(), name: z.string() }));

const opened = z.object({
  system: z.string(),
  tools: z.array(toolSpec),
  persona: z.string().nullable().exactOptional(),
  versions: z.array(promptVersion).exactOptional(),

  // The prompt and the tools stand when the status lines can't be read.
  status: z.union([statusLines, unreadable]),
  groups: readableItems(toolGroup),
  otherAgents: otherAgents.exactOptional(),
});

const block = z.object({
  title: z.string(),
  text: z.string(),
  opensAs: z.string().exactOptional(),
});

// A signature is the provider's own, and goes back to it as it came.
const answerBlock = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string(),
    signature: z.string().exactOptional(),
  }),
  z.object({
    type: z.literal('reasoning'),
    text: z.string(),
    signature: z.string().exactOptional(),
    isRedacted: z.literal(true).exactOptional(),
  }),
  z.object({
    type: z.literal('tool-use'),
    id: z.string(),
    name: z.string(),
    input: jsonObject,
    signature: z.string().exactOptional(),
  }),
]);

const answerSource = z.object({ provider: z.string(), api: z.string(), model: z.string() });

const answer = z.object({
  message: z.object({
    role: z.literal('assistant'),
    content: z.array(answerBlock),
    source: answerSource,
  }),
});

const newsItem = z.object({
  atMs: z.number(),
  text: z.string(),
  isLiveOnly: z.boolean(),
});

const historyMessage = z.object({
  from: z.string().exactOptional(),
  atMs: z.number(),
  text: z.string(),
  sender: z.string().exactOptional(),
  shortID: z.string().exactOptional(),
  messageType: z.string().exactOptional(),
  zone: z.string().exactOptional(),
  session: z.string().exactOptional(),
  writtenAtMs: z.number().exactOptional(),
  isSpoken: z.literal(true).exactOptional(),
  isCutShort: z.literal(true).exactOptional(),
  blockID: z.string().exactOptional(),
  pasted: pasted.exactOptional(),
  ...KEPT_FILES_SCHEMA.shape,
});

// The words that each transcript event holds. An event of any other kind holds none.
export const LOOP_PAYLOAD_SCHEMAS = {
  [LOOP_KINDS.wake]: words,
  [LOOP_KINDS.input]: input,
  [LOOP_KINDS.context]: z.object({ blocks: readableItems(block) }),
  [LOOP_KINDS.opened]: opened,
  [LOOP_KINDS.headsUp]: words,
  [LOOP_KINDS.message]: answer,
  [LOOP_KINDS.toolUseInput]: z.object({ input: jsonObject }),
  [LOOP_KINDS.toolUseEnded]: z.object({
    text: z.string(),
    isError: z.boolean(),
    changed: changed.exactOptional(),
    loads: z.array(toolSpec).exactOptional(),
  }),
  [LOOP_KINDS.requestEnded]: z.object({ detail: z.string() }),
  [LOOP_KINDS.compacted]: z.object({ summary: z.string() }),
  [LOOP_KINDS.renewed]: z.object({
    messages: readableItems(historyMessage),

    // Only a renewal that carried news over keeps any. The messages stand when it can't be read.
    news: z.union([readableItems(newsItem), unreadable]).optional(),
  }),
  [LOOP_KINDS.news]: z.object({
    tools: z.array(z.string()),
    otherAgents: otherAgents.exactOptional(),
    items: readableItems(newsItem),
  }),
  [LOOP_KINDS.taskState]: words,
};

type Schemas = typeof LOOP_PAYLOAD_SCHEMAS;

export type WordedKind = keyof Schemas;

export type LoopPayload<Kind extends WordedKind> = z.infer<Schemas[Kind]>;

// A list whose items stand alone, so one that can't be read is left out and the rest still show.
function readableItems<Item>(item: z.ZodType<Item>) {
  return z.array(z.unknown()).transform((items) =>
    items.flatMap((value) => {
      const read = item.safeParse(value);

      return read.success ? [read.data] : [];
    }),
  );
}
