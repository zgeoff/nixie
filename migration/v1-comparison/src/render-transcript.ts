import { isDeepStrictEqual } from 'node:util';
import { match } from 'ts-pattern';
import type {
  TranscriptBlock,
  TranscriptMessage,
  TranscriptRequest,
  TranscriptTool,
} from './types.ts';

// Writes each request as plain text that a line diff can compare. A request repeats the system
// prompt, the tools and the messages that the thread's request before it held, so the text names
// that request in their place, and shows only what changed.
export function renderTranscript(title: string, requests: readonly TranscriptRequest[]): string {
  const sections = requests.map((request, index) => {
    const beforeIndex = requests
      .slice(0, index)
      .findLastIndex((earlier) => earlier.thread === request.thread);

    const earlier = requests[beforeIndex];
    const before = earlier === undefined ? null : { ...earlier, number: beforeIndex + 1 };

    return [
      `## Request ${index + 1}, ${request.thread}`,
      '### System prompt',
      before !== null && before.system === request.system
        ? `The same as request ${before.number}.`
        : request.system,
      `### Tools`,
      before !== null && isDeepStrictEqual(before.tools, request.tools)
        ? `The same as request ${before.number}.`
        : renderTools(request.tools),
      '### Messages',
      ...renderMessages(request.messages, before),
    ].join('\n\n');
  });

  return `${[`# ${title}`, ...sections].join('\n\n')}\n`;
}

function renderTools(tools: readonly TranscriptTool[]): string {
  return tools.length === 0
    ? 'None.'
    : tools
        .map((tool) =>
          [`#### ${tool.name}`, tool.description, JSON.stringify(tool.inputSchema, null, 2)].join(
            '\n\n',
          ),
        )
        .join('\n\n');
}

function renderMessages(
  messages: readonly TranscriptMessage[],
  before: (TranscriptRequest & { readonly number: number }) | null,
): readonly string[] {
  const kept =
    before !== null &&
    before.messages.length > 0 &&
    before.messages.length <= messages.length &&
    isDeepStrictEqual(before.messages, messages.slice(0, before.messages.length))
      ? before.messages.length
      : 0;

  const rendered = messages
    .slice(kept)
    .map((message, index) => renderMessage(message, kept + index + 1));

  return kept === 0 || before === null
    ? rendered
    : [`Messages 1 to ${kept} are those of request ${before.number}.`, ...rendered];
}

function renderMessage(message: TranscriptMessage, number: number): string {
  const heading = match(message)
    .with({ role: 'user' }, () => `#### ${number}. User`)
    .with({ role: 'assistant' }, () => `#### ${number}. Assistant`)
    .with({ role: 'result' }, (result) =>
      result.isError
        ? `#### ${number}. Result of ${result.name}, an error`
        : `#### ${number}. Result of ${result.name}`,
    )
    .exhaustive();

  return [heading, ...message.blocks.map(renderBlock)].join('\n\n');
}

function renderBlock(block: TranscriptBlock): string {
  return match(block)
    .with({ kind: 'text' }, (text) => text.text)
    .with(
      { kind: 'image' },
      (image) => `[a picture, ${image.mediaType}, ${image.bytes} bytes, sha256 ${image.digest}]`,
    )
    .with({ kind: 'reasoning' }, (reasoning) => `[reasoning]\n${reasoning.text}`)
    .with({ kind: 'call' }, (call) => `[call ${call.name}]\n${JSON.stringify(call.input, null, 2)}`)
    .exhaustive();
}
