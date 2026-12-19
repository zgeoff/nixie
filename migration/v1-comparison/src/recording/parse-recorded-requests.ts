import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { Transcript, TranscriptBlock, TranscriptMessage } from '../types.ts';

const blockSchema: z.ZodType<TranscriptBlock> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({
    kind: z.literal('image'),
    mediaType: z.string(),
    bytes: z.int().nonnegative(),
    digest: z.string(),
  }),
  z.object({ kind: z.literal('reasoning'), text: z.string() }),
  z.object({ kind: z.literal('call'), name: z.string(), input: z.unknown() }),
]);

const messageSchema: z.ZodType<TranscriptMessage> = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), blocks: z.array(blockSchema) }),
  z.object({ role: z.literal('assistant'), blocks: z.array(blockSchema) }),
  z.object({
    role: z.literal('result'),
    name: z.string(),
    isError: z.boolean(),
    blocks: z.array(blockSchema),
  }),
]);

const stepSchema = z.object({ name: z.string(), firstRequest: z.int().nonnegative() });

const toolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.unknown(),
});

const placeSchema = z.int().nonnegative();

const requestSchema = z.object({
  thread: z.string(),
  system: placeSchema,
  tools: z.array(placeSchema),
  messages: z.array(placeSchema),
});

const recordedSchema = z.object({
  steps: z.array(stepSchema),
  systems: z.array(z.string()),
  tools: z.array(toolSchema),
  messages: z.array(messageSchema),
  requests: z.array(requestSchema),
});

// Reads back the transcript that the recorded requests hold, each part from its place in its list.
export function parseRecordedRequests(text: string): Transcript {
  const recorded = recordedSchema.parse(JSON.parse(text));

  return {
    steps: recorded.steps,
    requests: recorded.requests.map((request) => ({
      thread: request.thread,
      system: pick(recorded.systems, request.system),
      tools: request.tools.map((place) => pick(recorded.tools, place)),
      messages: request.messages.map((place) => pick(recorded.messages, place)),
    })),
  };
}

function pick<T>(list: readonly T[], place: number): T {
  const value = list[place];

  invariant(value !== undefined, `a request names part ${place}, which the recording lacks`);

  return value;
}
