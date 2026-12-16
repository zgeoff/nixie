import type { AssistantMessage, Context, Message } from '@earendil-works/pi-ai';
import { match } from 'ts-pattern';
import type { AnswerBlock, AnswerMessage, ProviderMessage, ProviderRequest } from '../types.ts';

// Every timestamp is 0, so the same request gives the same body.
export function toPackageContext(request: ProviderRequest): Context {
  return {
    systemPrompt: request.system,
    messages: request.messages.map((message) => toPackageMessage(message)),
    tools: request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    })),
  };
}

function toPackageMessage(message: ProviderMessage): Message {
  return match(message)
    .returnType<Message>()
    .with({ role: 'assistant' }, (answer) => toAssistantMessage(answer))
    .with({ role: 'user' }, (user) => ({
      role: 'user',
      content: [{ type: 'text', text: user.text }],
      timestamp: 0,
    }))
    .with({ role: 'result' }, (result) => ({
      role: 'toolResult',
      toolCallId: result.callID,
      toolName: result.name,
      content: [{ type: 'text', text: result.text }],
      isError: result.isError,
      timestamp: 0,
    }))
    .exhaustive();
}

// The package wants usage on each assistant message it sends back, and reads none of it.
const UNREAD_USAGE: AssistantMessage['usage'] = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function toAssistantMessage(message: AnswerMessage): AssistantMessage {
  const hasCalls = message.content.some((block) => block.type === 'call');

  return {
    role: 'assistant',
    content: message.content.map((block) => toAssistantBlock(block)),
    api: message.source.api,
    provider: message.source.provider,
    model: message.source.model,
    usage: UNREAD_USAGE,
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
      arguments: { ...call.input },
      ...(call.signature === undefined ? {} : { thoughtSignature: call.signature }),
    }))
    .exhaustive();
}
