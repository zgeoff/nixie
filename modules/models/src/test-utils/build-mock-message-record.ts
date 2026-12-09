import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import type { AnswerBlock } from '@heynixie/wire/loop';
import { modelMessageCodec } from '../transcript/model-message-codec';

interface MessageOverrides {
  readonly sequence?: number;
  readonly request?: number;
  readonly content?: AnswerBlock[];
}

// A model's answer with one text block and no calls, with its fields readable. The payload's call
// count is the number of call blocks in the content.
export function buildMockMessageRecord(overrides: MessageOverrides = {}): LogRecord {
  const content = overrides.content ?? [{ type: 'text', text: 'Bed 3 holds kale.' }];

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 3,
    kind: 'model.message',
    thread: 'conversation',
    payload: modelMessageCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: overrides.request ?? 2,
      stop: content.some((block) => block.type === 'call') ? 'calls' : 'end',
      calls: content.filter((block) => block.type === 'call').length,
      usage: {
        uncachedInputTokens: 120,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 40,
      },
    }),
    erasable: {
      status: 'readable',
      fields: {
        message: {
          role: 'assistant',
          content,
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
      },
    },
  });
}
