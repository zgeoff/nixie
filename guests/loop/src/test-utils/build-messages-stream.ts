import type { ScriptedStream } from './build-scripted-model-api';

export type MessagesBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'thinking'; readonly thinking: string; readonly signature: string }
  | {
      readonly type: 'tool_use';
      readonly id: string;
      readonly name: string;
      readonly input: Readonly<Record<string, unknown>>;
    };

export interface MessagesUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite5m: number;
  readonly cacheWrite1h: number;
}

export interface MessagesStreamParts {
  readonly blocks: readonly MessagesBlock[];

  // null ends the stream after the blocks, before the API says why the message stopped
  readonly stopReason: string | null;
  readonly usage?: MessagesUsage;
}

const defaultUsage: MessagesUsage = {
  input: 40,
  output: 9,
  cacheRead: 0,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
};

// The stream of events the Messages API sends for one answer of claude-sonnet-5-5.
export function buildMessagesStream(parts: MessagesStreamParts): ScriptedStream {
  const usage = parts.usage ?? defaultUsage;

  const start = {
    type: 'message_start',
    message: {
      id: 'msg_loop_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: usage.input,
        output_tokens: 1,
        cache_read_input_tokens: usage.cacheRead,
        cache_creation_input_tokens: usage.cacheWrite5m + usage.cacheWrite1h,
        cache_creation: {
          ephemeral_5m_input_tokens: usage.cacheWrite5m,
          ephemeral_1h_input_tokens: usage.cacheWrite1h,
        },
      },
    },
  };

  const blocks = parts.blocks.flatMap((block, index) => buildBlockEvents(block, index));

  const end =
    parts.stopReason === null
      ? []
      : [
          {
            type: 'message_delta',
            delta: { stop_reason: parts.stopReason, stop_sequence: null },
            usage: { output_tokens: usage.output },
          },
          { type: 'message_stop' },
        ];

  return { kind: 'stream', events: [start, ...blocks, ...end] };
}

function buildBlockEvents(block: MessagesBlock, index: number): { readonly type: string }[] {
  const stop = { type: 'content_block_stop', index };

  if (block.type === 'text') {
    return [
      { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } },
      stop,
    ];
  }

  if (block.type === 'thinking') {
    return [
      {
        type: 'content_block_start',
        index,
        content_block: { type: 'thinking', thinking: '', signature: '' },
      },
      {
        type: 'content_block_delta',
        index,
        delta: { type: 'thinking_delta', thinking: block.thinking },
      },
      {
        type: 'content_block_delta',
        index,
        delta: { type: 'signature_delta', signature: block.signature },
      },
      stop,
    ];
  }

  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} },
    },
    {
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
    },
    stop,
  ];
}
