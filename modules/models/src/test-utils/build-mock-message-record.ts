import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import type { AnswerBlock } from '@heynixie/wire/loop';
import { modelMessageCodec } from '../transcript/model-message-codec';

interface MessageOverrides {
  readonly sequence?: number;
  readonly request?: number;
  readonly content?: AnswerBlock[];
  readonly calls?: number;
  readonly stop?: 'end' | 'calls' | 'output_cap' | 'refusal';

  // null for an answer whose guest reported no usage
  readonly usage?: {
    readonly uncachedInputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWrite5mTokens: number;
    readonly cacheWrite1hTokens: number;
    readonly outputTokens: number;
  } | null;
}

export function buildMockMessageRecord(overrides: MessageOverrides = {}): LogRecord {
  const content = overrides.content ?? [{ type: 'text', text: 'Bed 3 holds kale.' }];

  const usage =
    overrides.usage === undefined
      ? {
          uncachedInputTokens: 120,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 40,
        }
      : overrides.usage;

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 3,
    kind: 'model.message',
    thread: 'conversation',
    payload: modelMessageCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: overrides.request ?? 2,
      stop: overrides.stop ?? (content.some((block) => block.type === 'call') ? 'calls' : 'end'),
      calls: overrides.calls ?? content.filter((block) => block.type === 'call').length,
      ...(usage === null ? {} : { usage }),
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
