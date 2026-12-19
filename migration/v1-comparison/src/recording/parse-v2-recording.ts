import { match } from 'ts-pattern';
import { z } from 'zod';
import type {
  Transcript,
  TranscriptBlock,
  TranscriptMessage,
  TranscriptRequest,
} from '../types.ts';

// The parts of v2's model requests that the comparison reads. Each schema keeps the fields a
// request carries and drops the rest, such as a call's ID and the model an answer came from.
const answerBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('reasoning'), text: z.string() }),
  z.object({ type: z.literal('call'), name: z.string(), input: z.unknown() }),
]);

const messageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), text: z.string() }),
  z.object({ role: z.literal('assistant'), content: z.array(answerBlockSchema) }),
  z.object({
    role: z.literal('result'),
    name: z.string(),
    isError: z.boolean(),
    text: z.string(),
  }),
]);

const toolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.unknown(),
});

const requestSchema = z.object({
  system: z.string(),
  tools: z.array(toolSchema),
  messages: z.array(messageSchema),
});

const stepSchema = z.object({ name: z.string(), firstRequest: z.int().nonnegative() });

// What the comparison's v2 run writes: where each step began, and every request in order.
const recordingSchema = z.object({
  steps: z.array(stepSchema),
  requests: z.array(requestSchema),
});

// Turns what the comparison's v2 run wrote into the steps and the requests that v2 sent the model.
export function parseV2Recording(recording: unknown): Transcript {
  const parsed = recordingSchema.parse(recording);

  return { steps: parsed.steps, requests: parsed.requests.map(buildRequest) };
}

// v2 writes this phrase into the system prompt of every task, and never into the conversation's.
const TASK_PROMPT_MARK = 'a task working for';

function buildRequest(request: z.output<typeof requestSchema>): TranscriptRequest {
  return {
    thread: request.system.includes(TASK_PROMPT_MARK) ? 'task' : 'conversation',
    system: request.system,
    tools: request.tools,
    messages: request.messages.map(buildMessage),
  };
}

function buildMessage(message: z.output<typeof messageSchema>): TranscriptMessage {
  return match(message)
    .with({ role: 'user' }, (user): TranscriptMessage => ({
      role: 'user',
      blocks: [{ kind: 'text', text: user.text }],
    }))
    .with({ role: 'assistant' }, (answer): TranscriptMessage => ({
      role: 'assistant',
      blocks: answer.content.map(buildAnswerBlock),
    }))
    .with({ role: 'result' }, (result): TranscriptMessage => ({
      role: 'result',
      name: result.name,
      isError: result.isError,
      blocks: [{ kind: 'text', text: result.text }],
    }))
    .exhaustive();
}

function buildAnswerBlock(block: z.output<typeof answerBlockSchema>): TranscriptBlock {
  return match(block)
    .with({ type: 'text' }, (text): TranscriptBlock => ({ kind: 'text', text: text.text }))
    .with({ type: 'reasoning' }, (reasoning): TranscriptBlock => ({
      kind: 'reasoning',
      text: reasoning.text,
    }))
    .with({ type: 'call' }, (call): TranscriptBlock => ({
      kind: 'call',
      name: call.name,
      input: call.input,
    }))
    .exhaustive();
}
