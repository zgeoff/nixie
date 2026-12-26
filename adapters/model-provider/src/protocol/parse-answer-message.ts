import { isRecord } from '@zgeoff/std';
import type { AnswerBlock, AnswerMessage } from '../types.ts';
import { isJsonObject } from './is-json-object.ts';

export function parseAnswerMessage(value: unknown): AnswerMessage | null {
  if (!isRecord(value) || value['role'] !== 'assistant' || !Array.isArray(value['content'])) {
    return null;
  }

  const source = value['source'];

  if (
    !isRecord(source) ||
    typeof source['provider'] !== 'string' ||
    typeof source['api'] !== 'string' ||
    typeof source['model'] !== 'string'
  ) {
    return null;
  }

  const content: AnswerBlock[] = [];

  for (const item of value['content']) {
    const block = parseBlock(item);

    if (block === null) {
      return null;
    }

    content.push(block);
  }

  return {
    role: 'assistant',
    content,
    source: { provider: source['provider'], api: source['api'], model: source['model'] },
  };
}

function parseBlock(value: unknown): AnswerBlock | null {
  if (!isRecord(value)) {
    return null;
  }

  const signature = value['signature'];

  if (signature !== undefined && typeof signature !== 'string') {
    return null;
  }

  const signed = signature === undefined ? {} : { signature };

  if (value['type'] === 'text' && typeof value['text'] === 'string') {
    return { type: 'text', text: value['text'], ...signed };
  }

  if (value['type'] === 'reasoning' && typeof value['text'] === 'string') {
    const isRedacted = value['isRedacted'];

    if (isRedacted !== undefined && isRedacted !== true) {
      return null;
    }

    return {
      type: 'reasoning',
      text: value['text'],
      ...signed,
      ...(isRedacted === true ? { isRedacted } : {}),
    };
  }

  const input = value['input'];

  if (
    value['type'] === 'tool-use' &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    isJsonObject(input)
  ) {
    return { type: 'tool-use', id: value['id'], name: value['name'], input, ...signed };
  }

  return null;
}
