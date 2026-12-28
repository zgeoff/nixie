import { isRecord } from './is-record.ts';

type Fields = Readonly<Record<string, unknown>>;

export function buildBound(body: Fields, bytes: number) {
  const output = body['max_tokens'];

  return typeof output === 'number' &&
    Number.isInteger(output) &&
    output > 0 &&
    findUnboundedMessagesInput(body) === null
    ? { bytes, output }
    : null;
}

function findUnboundedMessagesInput(body: Readonly<Record<string, unknown>>): string | null {
  for (const key of ['mcp_servers', 'container']) {
    if (isPresent(body[key])) {
      return key;
    }
  }

  const messages = Array.isArray(body['messages']) ? body['messages'] : [];

  for (const message of messages) {
    const content = isRecord(message) ? message['content'] : undefined;

    for (const block of collectBlocks(content)) {
      if (hasUnboundedSource(block)) {
        return 'messages.content.source';
      }

      if (
        block['type'] === 'tool_result' &&
        collectBlocks(block['content']).some((inner) => hasUnboundedSource(inner))
      ) {
        return 'messages.content.source';
      }
    }
  }

  return null;
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
}

function collectBlocks(content: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(content) ? content.filter((block) => isRecord(block)) : [];
}

const messagesSourceTypesBounded = new Set(['base64', 'text', 'content']);

function hasUnboundedSource(block: Readonly<Record<string, unknown>>): boolean {
  if (block['type'] !== 'image' && block['type'] !== 'document') {
    return false;
  }

  const source = block['source'];

  return (
    isRecord(source) &&
    !(typeof source['type'] === 'string' && messagesSourceTypesBounded.has(source['type']))
  );
}
