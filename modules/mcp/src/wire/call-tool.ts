import { SendRefusedError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerLine } from '../types.ts';
import { sendRequest } from './send-request.ts';

export interface ToolCall {
  readonly tool: string;
  readonly input: JsonObject;
  readonly signal: AbortSignal;
}

const MAX_REPLY_BYTES = 8 * 1024 * 1024;
const blockSchema = z.object({ type: z.string(), text: z.string().optional() });

const resultSchema = z.object({
  resultType: z.string().optional(),
  content: z.array(blockSchema).default([]),
  structuredContent: z.json().optional(),
  isError: z.boolean().optional(),
});

// Runs one tool and returns the text it answers with. A server that fails in its own words may have
// changed something first.
export async function callTool(line: ServerLine, call: ToolCall): Promise<string> {
  const answer = await sendRequest(line, {
    method: 'tools/call',
    name: call.tool,
    params: { name: call.tool, arguments: call.input },
    maxBytes: MAX_REPLY_BYTES,
    signal: call.signal,
  });

  if (answer.kind === 'error') {
    throw new SendRefusedError(`The server answered: ${cutText(answer.message)}`, {
      mayHaveChanged: true,
    });
  }

  const result = resultSchema.parse(answer.result);

  if (result.resultType !== undefined && result.resultType !== 'complete') {
    throw new SendRefusedError(
      "the server asked for more before it would finish, which nixie can't answer yet",
      {
        mayHaveChanged: true,
      },
    );
  }

  const text = renderResult(result);

  if (result.isError === true) {
    throw new SendRefusedError(`The server answered: ${text}`, { mayHaveChanged: true });
  }

  return text;
}

const MAX_TEXT_CHARS = 100_000;

function cutText(text: string): string {
  return text.length <= MAX_TEXT_CHARS
    ? text
    : `${text.slice(0, MAX_TEXT_CHARS).toWellFormed()}\n\n[cut at ${MAX_TEXT_CHARS} characters]`;
}

function renderResult(result: z.output<typeof resultSchema>): string {
  const texts = result.content.flatMap((block) =>
    block.type === 'text' && block.text !== undefined ? [block.text] : [],
  );

  const hidden = result.content.length - texts.length;

  // A server that answers with data should repeat it as text, so the data counts only alone.
  if (texts.length === 0 && result.structuredContent !== undefined) {
    texts.push(JSON.stringify(result.structuredContent));
  }

  return [
    cutText(texts.join('\n\n')),
    ...(hidden === 0 ? [] : [`[left out ${hidden} parts of the reply that are not text]`]),
  ]
    .filter((part) => part !== '')
    .join('\n\n');
}
