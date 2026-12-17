import { z } from 'zod';

const textBlock = z.object({ type: z.literal('text'), text: z.string() });

const toolResultBlock = z.object({
  type: z.literal('tool_result'),
  content: z.union([z.string(), z.array(textBlock)]),
});

const block = z.union([textBlock, toolResultBlock, z.object({ type: z.string() })]);
const content = z.union([z.string(), z.array(block)]);
const requestMessage = z.object({ role: z.string(), content });
const requestBody = z.object({ messages: z.array(requestMessage) });

// The texts of the last user message of a Messages API request body, each text block and each tool
// result as one string, in order: what the model reads as the newest turn.
export function readModelRequestTexts(body: string): readonly string[] {
  const parsed = requestBody.parse(JSON.parse(body));
  const last = parsed.messages.findLast((message) => message.role === 'user');

  if (last === undefined) {
    return [];
  }

  if (typeof last.content === 'string') {
    return [last.content];
  }

  return last.content.flatMap((part) => {
    const text = textBlock.safeParse(part);

    if (text.success) {
      return [text.data.text];
    }

    const result = toolResultBlock.safeParse(part);

    if (!result.success) {
      return [];
    }

    return typeof result.data.content === 'string'
      ? [result.data.content]
      : [result.data.content.map((entry) => entry.text).join('')];
  });
}
