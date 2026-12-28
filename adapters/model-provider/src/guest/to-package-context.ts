import type {
  AssistantMessage,
  Context,
  ImageContent,
  Message,
  TextContent,
  Tool,
} from '@earendil-works/pi-ai';
import { match } from 'ts-pattern';
import type {
  AnswerBlock,
  AnswerMessage,
  ModelMessage,
  ModelPicture,
  ModelRequest,
  ToolSpec,
} from '../types.ts';

// Every timestamp is 0, so the same request gives the same body. The package sends a tool that a result
// loaded at that result's place where the model takes one there, and in the request's tool list
// where it doesn't.
export function toPackageContext(request: ModelRequest): Context {
  return {
    systemPrompt: request.system,
    messages: request.messages.flatMap((message) => [
      toPackageMessage(message),
      ...toLoadMessages(message),
    ]),
    tools: request.tools.map((tool) => toPackageTool(tool)),
  };
}

function toPackageMessage(message: ModelMessage): Message {
  return match(message)
    .returnType<Message>()
    .with({ role: 'assistant' }, (answer) => toAssistantMessage(answer))
    .with({ role: 'user' }, (user) => ({
      role: 'user',
      content: collectPicturedContent(user.text, user.pictures ?? []),
      timestamp: 0,
    }))
    .with({ role: 'result' }, (result) => ({
      role: 'toolResult',
      toolCallId: result.toolUseID,
      toolName: result.name,
      content: collectPicturedContent(result.text, result.pictures ?? []),
      isError: result.isError,
      timestamp: 0,
    }))
    .exhaustive();
}

// The package uses totalTokens as its starting point when sizing the next answer.
const EMPTY_USAGE: AssistantMessage['usage'] = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function toAssistantMessage(message: AnswerMessage): AssistantMessage {
  const hasToolUses = message.content.some((block) => block.type === 'tool-use');

  return {
    role: 'assistant',
    content: message.content.map((block) => toAssistantBlock(block)),
    api: message.source.api,
    provider: message.source.provider,
    model: message.source.model,
    usage: { ...EMPTY_USAGE, totalTokens: message.contextTokens ?? 0 },
    stopReason: hasToolUses ? 'toolUse' : 'stop',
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
    .with({ type: 'tool-use' }, (toolUse) => ({
      type: 'toolCall' as const,
      id: toolUse.id,
      name: toolUse.name,
      arguments: { ...toolUse.input },
      ...(toolUse.signature === undefined ? {} : { thoughtSignature: toolUse.signature }),
    }))
    .exhaustive();
}

// The text, cut after the line that names each picture, with the picture right there. A picture that no
// line names follows the text.
function collectPicturedContent(
  text: string,
  pictures: readonly ModelPicture[],
): (TextContent | ImageContent)[] {
  const content: (TextContent | ImageContent)[] = [];
  const unmarked: ImageContent[] = [];
  let start = 0;

  for (const picture of pictures) {
    const marker = picture.marker;
    const image: ImageContent = { type: 'image', mimeType: picture.mediaType, data: picture.data };
    const markerStart = marker === undefined ? -1 : text.indexOf(marker, start);

    if (marker === undefined || markerStart === -1) {
      unmarked.push(image);
    } else {
      const end = markerStart + marker.length;

      content.push({ type: 'text', text: text.slice(start, end) }, image);

      start = end;
    }
  }

  const rest = text.slice(start);

  return [
    ...content,
    ...(rest === '' && content.length > 0 ? [] : [{ type: 'text' as const, text: rest }]),
    ...unmarked,
  ];
}

function toLoadMessages(message: ModelMessage): readonly Message[] {
  const loads = message.role === 'result' ? (message.loads ?? []) : [];

  return loads.length === 0
    ? []
    : [
        {
          role: 'system',
          content: '',
          toolsAdded: loads.map((tool) => toPackageTool(tool)),
          timestamp: 0,
        },
      ];
}

function toPackageTool(tool: ToolSpec): Tool {
  return { name: tool.name, description: tool.description, parameters: tool.inputSchema };
}
