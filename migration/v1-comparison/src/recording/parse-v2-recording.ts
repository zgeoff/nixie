import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type {
  Transcript,
  TranscriptBlock,
  TranscriptMessage,
  TranscriptRequest,
} from '../types.ts';

// Each schema names every field of v2's model requests, so a field that v2 adds fails the parse
// until the comparison accounts for it. Compare the transcript, leaving out transport settings
// such as tool choice and the token count used to size the next response.
const signatureSchema = z.string().optional();

const answerBlockSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: z.string(), signature: signatureSchema }),
  z.strictObject({ type: z.literal('reasoning'), text: z.string(), signature: signatureSchema }),
  z.strictObject({
    type: z.literal('tool-use'),
    id: z.string(),
    name: z.string(),
    input: z.unknown(),
    signature: signatureSchema,
  }),
]);

const sourceSchema = z.strictObject({ provider: z.string(), api: z.string(), model: z.string() });

// A picture in base64, and the line of the text that it follows. A result's picture has no line.
const pictureSchema = z.strictObject({
  marker: z.string().optional(),
  mediaType: z.string(),
  data: z.string(),
});

const picturesSchema = z.array(pictureSchema).optional();

const messageSchema = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('user'), text: z.string(), pictures: picturesSchema }),
  z.strictObject({
    role: z.literal('assistant'),
    content: z.array(answerBlockSchema),
    source: sourceSchema,
    contextTokens: z.int().nonnegative().optional(),
  }),
  z.strictObject({
    role: z.literal('result'),
    toolUseID: z.string(),
    name: z.string(),
    isError: z.boolean(),
    text: z.string(),
    pictures: picturesSchema,
  }),
]);

const toolSchema = z.strictObject({
  name: z.string(),
  description: z.string(),
  inputSchema: z.unknown(),
});

const requestSchema = z.strictObject({
  cacheKey: z.string(),
  toolChoice: z.literal('none').optional(),
  system: z.string(),
  tools: z.array(toolSchema),
  messages: z.array(messageSchema),
});

const stepSchema = z.strictObject({ name: z.string(), firstRequest: z.int().nonnegative() });

// What the comparison's v2 run writes: where each step began, and every request in order.
const recordingSchema = z.strictObject({
  steps: z.array(stepSchema),
  requests: z.array(requestSchema),
});

// Turns what the comparison's v2 run wrote into the steps and the requests that v2 sent the model.
export function parseV2Recording(recording: unknown): Transcript {
  const parsed = recordingSchema.parse(recording);

  invariant(
    parsed.requests.every(isEachResultPaired),
    'each result answers an earlier tool use of the same name',
  );

  return { steps: parsed.steps, requests: parsed.requests.map(buildRequest) };
}

// The comparison shows a result with the name of its tool use and drops the tool use's ID, so the ID
// must pair each result with an earlier tool use of that name.
function isEachResultPaired(request: z.output<typeof requestSchema>): boolean {
  const toolUses = new Map<string, string>();

  return request.messages.every((message) =>
    match(message)
      .with({ role: 'assistant' }, (answer) => {
        for (const block of answer.content) {
          if (block.type === 'tool-use') {
            toolUses.set(block.id, block.name);
          }
        }

        return true;
      })
      .with({ role: 'result' }, (result) => toolUses.get(result.toolUseID) === result.name)
      .with({ role: 'user' }, () => true)
      .exhaustive(),
  );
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
      blocks: [{ kind: 'text', text: user.text }, ...buildPictures(user.pictures)],
    }))
    .with({ role: 'assistant' }, (answer): TranscriptMessage => ({
      role: 'assistant',
      blocks: answer.content.map(buildAnswerBlock),
    }))
    .with({ role: 'result' }, (result): TranscriptMessage => ({
      role: 'result',
      name: result.name,
      isError: result.isError,
      blocks: [{ kind: 'text', text: result.text }, ...buildPictures(result.pictures)],
    }))
    .exhaustive();
}

// The pictures come after the whole text, because the marker of each is in it.
function buildPictures(pictures: z.output<typeof picturesSchema>): readonly TranscriptBlock[] {
  return (pictures ?? []).map((picture) => {
    const bytes = Buffer.from(picture.data, 'base64');

    return {
      kind: 'image',
      mediaType: picture.mediaType,
      bytes: bytes.length,
      digest: new Bun.CryptoHasher('sha256').update(bytes).digest('hex').slice(0, 8),
    };
  });
}

function buildAnswerBlock(block: z.output<typeof answerBlockSchema>): TranscriptBlock {
  return match(block)
    .with({ type: 'text' }, (text): TranscriptBlock => ({ kind: 'text', text: text.text }))
    .with({ type: 'reasoning' }, (reasoning): TranscriptBlock => ({
      kind: 'reasoning',
      text: reasoning.text,
    }))
    .with({ type: 'tool-use' }, (toolUse): TranscriptBlock => ({
      kind: 'call',
      name: toolUse.name,
      input: toolUse.input,
    }))
    .exhaustive();
}
