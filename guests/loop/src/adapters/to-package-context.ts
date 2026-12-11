import type {
  AssistantMessage,
  Context,
  ImageContent,
  Message,
  TextContent,
} from '@earendil-works/pi-ai';
import type { AnswerBlock, AnswerMessage, FrameBlock, FrameInput } from '@heynixie/wire/loop';
import { match } from 'ts-pattern';

interface HeldCall {
  readonly id: string;
  readonly name: string;
}

// Every timestamp is 0, so the same input gives the same request. A check sends no tools. A
// result's `call` counts among the calls of the nearest assistant message before it.
export function toPackageContext(input: FrameInput, hasOutput: boolean): Context {
  let calls: readonly HeldCall[] = [];

  const messages = input.messages.map((message): Message => {
    if (message.role === 'assistant') {
      calls = message.content.flatMap((block) =>
        block.type === 'call' ? [{ id: block.id, name: block.name }] : [],
      );

      return toAssistantMessage(message, calls.length > 0);
    }

    return toInputMessage(message, calls);
  });

  const tools = hasOutput
    ? []
    : input.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      }));

  return { systemPrompt: input.system, messages, tools };
}

// The package wants usage on each assistant message it sends back, and reads none of it.
const unreadUsage: AssistantMessage['usage'] = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function toAssistantMessage(message: AnswerMessage, hasCalls: boolean): AssistantMessage {
  return {
    role: 'assistant',
    content: message.content.map((block) => toAssistantBlock(block)),
    api: message.source.api,
    provider: message.source.provider,
    model: message.source.model,
    usage: unreadUsage,
    stopReason: hasCalls ? 'toolUse' : 'stop',
    timestamp: 0,
  };
}

function toAssistantBlock(block: AnswerBlock): AssistantMessage['content'][number] {
  return match(block)
    .with({ type: 'text' }, (text) => ({
      type: 'text' as const,
      text: text.text,
      ...(text.signature === undefined ? {} : { textSignature: text.signature }),
    }))
    .with({ type: 'reasoning' }, (reasoning) => ({
      type: 'thinking' as const,
      thinking: reasoning.text,
      ...(reasoning.signature === undefined ? {} : { thinkingSignature: reasoning.signature }),
      ...(reasoning.isRedacted === true ? { redacted: true } : {}),
    }))
    .with({ type: 'call' }, (call) => ({
      type: 'toolCall' as const,
      id: call.id,
      name: call.name,
      arguments: call.input,
      ...(call.signature === undefined ? {} : { thoughtSignature: call.signature }),
    }))
    .exhaustive();
}

type FrameMessage = FrameInput['messages'][number];

function toInputMessage(
  message: Exclude<FrameMessage, AnswerMessage>,
  calls: readonly HeldCall[],
): Message {
  const content = message.content.map((block) => toInputBlock(block));

  if (message.role === 'user') {
    return { role: 'user', content, timestamp: 0 };
  }

  const call = calls[message.call];

  if (call === undefined) {
    throw new Error(`a result names call ${message.call}, which the answer before it lacks`);
  }

  return {
    role: 'toolResult',
    toolCallId: call.id,
    toolName: call.name,
    content,
    isError: message.isError,
    timestamp: 0,
  };
}

function toInputBlock(block: FrameBlock): TextContent | ImageContent {
  return block.type === 'text'
    ? { type: 'text', text: block.text }
    : { type: 'image', data: block.data, mimeType: block.mediaType };
}
