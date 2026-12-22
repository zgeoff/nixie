import { z } from 'zod';

const textBlock = z.object({ type: z.literal('text'), text: z.string() });

const toolResultBlock = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.union([z.string(), z.array(textBlock)]),
});

const block = z.union([toolResultBlock, z.object({ type: z.string() })]);

const requestMessage = z.object({
  role: z.string(),
  content: z.union([z.string(), z.array(block)]),
});

const requestBody = z.object({ messages: z.array(requestMessage) });

// The text of the result a Messages API request body carries for the tool call with toolUseID, or
// null when it carries none, so a check reads that one result and never another in the history.
export function readModelToolResult(body: string, toolUseID: string): string | null {
  const parsed = requestBody.parse(JSON.parse(body));

  for (const message of parsed.messages) {
    if (message.role !== 'user' || typeof message.content === 'string') {
      continue;
    }

    for (const part of message.content) {
      const result = toolResultBlock.safeParse(part);

      if (result.success && result.data.tool_use_id === toolUseID) {
        return typeof result.data.content === 'string'
          ? result.data.content
          : result.data.content.map((entry) => entry.text).join('');
      }
    }
  }

  return null;
}
