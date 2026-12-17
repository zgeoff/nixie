import { isRecord } from '@zgeoff/std';

export interface ToolResultBlock {
  readonly toolUseID: string;
  readonly isError: boolean;
  readonly text: string;
}

// The tool results a Messages API request body hands the provider, in order, as the model reads them.
export function collectToolResults(body: string): readonly ToolResultBlock[] {
  const parsed: unknown = JSON.parse(body);
  const messages = isRecord(parsed) && Array.isArray(parsed['messages']) ? parsed['messages'] : [];

  return messages.flatMap((message: unknown) => {
    const content =
      isRecord(message) && Array.isArray(message['content']) ? message['content'] : [];

    return content.flatMap((block: unknown) =>
      isRecord(block) && block['type'] === 'tool_result'
        ? [
            {
              toolUseID: String(block['tool_use_id']),
              isError: block['is_error'] === true,
              text: collectBlockText(block['content']),
            },
          ]
        : [],
    );
  });
}

function collectBlockText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return '';
  }

  return content
    .map((part: unknown) =>
      isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '',
    )
    .join('');
}
