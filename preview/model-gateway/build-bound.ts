import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

export function buildBound(body: Fields, bytes: number) {
  const output = body['max_tokens'];

  return typeof output === 'number' &&
    Number.isInteger(output) &&
    output > 0 &&
    findUnboundedMessagesInput(body) === null
    ? { bytes, output }
    : null;
}

function findUnboundedMessagesInput(body: Fields): string | null {
  for (const key of ['mcp_servers', 'container']) {
    if (isPresent(body[key])) {
      return key;
    }
  }

  const messages = Array.isArray(body['messages']) ? body['messages'] : [];

  for (const message of messages) {
    const content = isRecord(message) ? message['content'] : undefined;
    const blocks = collectBlocks(content);

    for (const block of blocks) {
      if (block['type'] === 'tool_result') {
        for (const inner of collectBlocks(block['content'])) {
          blocks.push(inner);
        }
      }

      if (block['type'] !== 'image' && block['type'] !== 'document') {
        continue;
      }

      const source = block['source'];

      if (!isRecord(source)) {
        continue;
      }

      if (source['type'] === 'content') {
        for (const inner of collectBlocks(source['content'])) {
          blocks.push(inner);
        }
      } else if (source['type'] !== 'base64' && source['type'] !== 'text') {
        return 'messages.content.source';
      }
    }
  }

  return null;
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
}

function collectBlocks(content: unknown): Fields[] {
  return Array.isArray(content) ? content.filter((block) => isRecord(block)) : [];
}
