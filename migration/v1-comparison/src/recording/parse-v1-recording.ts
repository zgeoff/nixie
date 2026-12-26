import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type {
  Transcript,
  TranscriptBlock,
  TranscriptMessage,
  TranscriptRequest,
} from '../types.ts';

// The parts of a frame that v1's host sends its loop guest, which the comparison reads. Each schema
// keeps the fields a request carries and drops the rest, such as the model's address.
const frameBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), mediaType: z.string(), data: z.base64() }),
]);

const answerBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('reasoning'), text: z.string() }),
  z.object({ type: z.literal('call'), name: z.string(), input: z.unknown() }),
]);

const frameMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.array(frameBlockSchema) }),
  z.object({
    role: z.literal('result'),
    call: z.int().nonnegative(),
    isError: z.boolean(),
    content: z.array(frameBlockSchema),
  }),
  z.object({ role: z.literal('assistant'), content: z.array(answerBlockSchema) }),
]);

const toolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.unknown(),
});

const requestInputSchema = z.object({
  system: z.string(),
  tools: z.array(toolSchema),
  messages: z.array(frameMessageSchema),
});

const requestFrameSchema = z.object({ type: z.literal('request'), input: requestInputSchema });
const abortFrameSchema = z.object({ type: z.literal('abort') });
const frameSchema = z.discriminatedUnion('type', [requestFrameSchema, abortFrameSchema]);
const stepSchema = z.object({ name: z.string(), firstRequest: z.int().nonnegative() });

// What v1's recorder writes: where each step began, and every frame v1's host sent, in order.
const recordingSchema = z.object({
  steps: z.array(stepSchema),
  frames: z.array(frameSchema),
});

// Turns what v1's recorder wrote into the steps and the requests that v1 sent the model.
export function parseV1Recording(recording: unknown): Transcript {
  const parsed = recordingSchema.parse(recording);

  return {
    steps: parsed.steps,
    requests: parsed.frames.flatMap((frame) =>
      match(frame)
        .with({ type: 'request' }, (request) => [buildRequest(request.input)])
        .with({ type: 'abort' }, () => [])
        .exhaustive(),
    ),
  };
}

// v1 writes this phrase into the system prompt of every task, and never into the conversation's.
const TASK_PROMPT_MARK = 'a task working for';

function buildRequest(input: z.output<typeof requestInputSchema>): TranscriptRequest {
  return {
    thread: input.system.includes(TASK_PROMPT_MARK) ? 'task' : 'conversation',
    system: input.system,
    tools: input.tools,
    messages: input.messages.map((message, index) =>
      buildMessage(message, input.messages.slice(0, index)),
    ),
  };
}

type FrameMessage = z.output<typeof frameMessageSchema>;

function buildMessage(message: FrameMessage, before: readonly FrameMessage[]): TranscriptMessage {
  return match(message)
    .with({ role: 'user' }, (user) => ({
      role: 'user' as const,
      blocks: user.content.map(buildFrameBlock),
    }))
    .with({ role: 'assistant' }, (assistant) => ({
      role: 'assistant' as const,
      blocks: assistant.content.map(buildAnswerBlock),
    }))
    .with({ role: 'result' }, (result) => ({
      role: 'result' as const,
      name: getCallName(result.call, before),
      isError: result.isError,
      blocks: result.content.map(buildFrameBlock),
    }))
    .exhaustive();
}

function buildFrameBlock(block: z.output<typeof frameBlockSchema>): TranscriptBlock {
  return match(block)
    .with({ type: 'text' }, (text) => ({ kind: 'text' as const, text: text.text }))
    .with({ type: 'image' }, (image) => {
      const bytes = Buffer.from(image.data, 'base64');

      return {
        kind: 'image' as const,
        mediaType: image.mediaType,
        bytes: bytes.byteLength,
        digest: new Bun.CryptoHasher('sha256').update(bytes).digest('hex').slice(0, 8),
      };
    })
    .exhaustive();
}

function buildAnswerBlock(block: z.output<typeof answerBlockSchema>): TranscriptBlock {
  return match(block)
    .with({ type: 'text' }, (text) => ({ kind: 'text' as const, text: text.text }))
    .with({ type: 'reasoning' }, (reasoning) => ({
      kind: 'reasoning' as const,
      text: reasoning.text,
    }))
    .with({ type: 'call' }, (call) => ({
      kind: 'call' as const,
      name: call.name,
      input: call.input,
    }))
    .exhaustive();
}

// A result names its call by its place among the calls of the nearest assistant message before it.
function getCallName(call: number, before: readonly FrameMessage[]): string {
  const asked = before.findLast((message) => message.role === 'assistant');
  const calls = asked?.content.filter((block) => block.type === 'call') ?? [];
  const named = calls[call];

  invariant(named?.type === 'call', `a result names call ${call}, which no message before made`);

  return named.name;
}
