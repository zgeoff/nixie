import { isDeepStrictEqual } from 'node:util';
import type { Transcript, TranscriptMessage, TranscriptRequest, TranscriptTool } from '../types.ts';
import { renderMessage } from './render-message.ts';

// Writes each request as plain text that a line diff can compare. A request repeats the system
// prompt, the tools and the messages that the thread's request before it held, so the text names
// that request in their place, and shows only what changed.
export function renderTranscript(title: string, transcript: Transcript): string {
  const requests = transcript.requests;

  const sections = requests.map((request, index) => {
    const step = transcript.steps.findLast((started) => started.firstRequest <= index);

    const beforeIndex = requests
      .slice(0, index)
      .findLastIndex((earlier) => earlier.thread === request.thread);

    const earlier = requests[beforeIndex];
    const before = earlier === undefined ? null : { ...earlier, number: beforeIndex + 1 };

    return [
      `## Request ${index + 1}, ${request.thread}${step === undefined ? '' : `: ${step.name}`}`,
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
