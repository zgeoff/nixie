import type { ScriptedStream } from './build-scripted-model-api';

export type ResponsesItem =
  | { readonly type: 'message'; readonly id: string; readonly text: string }
  | { readonly type: 'refusal'; readonly id: string; readonly refusal: string }
  | {
      readonly type: 'function_call';
      readonly id: string;
      readonly callID: string;
      readonly name: string;
      readonly input: Readonly<Record<string, unknown>>;
    }
  | {
      readonly type: 'reasoning';
      readonly id: string;
      readonly summary: string;
      readonly encrypted: string;
    };

export interface ResponsesUsage {
  readonly input: number;
  readonly cached: number;
  readonly output: number;
  readonly reasoning: number;
}

export interface ResponsesStreamParts {
  readonly items: readonly ResponsesItem[];

  // null ends the stream after the items, before the terminal response event
  readonly status: 'completed' | 'incomplete' | null;
  readonly incompleteReason?: string;
  readonly usage?: ResponsesUsage;
}

const defaultUsage: ResponsesUsage = { input: 40, cached: 0, output: 9, reasoning: 0 };

// The stream of events the Responses API sends for one response.
export function buildResponsesStream(parts: ResponsesStreamParts): ScriptedStream {
  const usage = parts.usage ?? defaultUsage;
  const items = parts.items.map((item) => toWireItem(item));

  const done = items.map((item, index) => ({
    type: 'response.output_item.done',
    output_index: index,
    item,
  }));

  const terminal =
    parts.status === null
      ? []
      : [
          {
            type: `response.${parts.status}`,
            response: {
              id: 'resp_loop_1',
              status: parts.status,
              incomplete_details:
                parts.incompleteReason === undefined ? null : { reason: parts.incompleteReason },
              output: items,
              usage: {
                input_tokens: usage.input,
                input_tokens_details: { cached_tokens: usage.cached },
                output_tokens: usage.output,
                output_tokens_details: { reasoning_tokens: usage.reasoning },
                total_tokens: usage.input + usage.output,
              },
            },
          },
        ];

  return {
    kind: 'stream',
    events: [
      { type: 'response.created', response: { id: 'resp_loop_1', status: 'in_progress' } },
      ...done,
      ...terminal,
    ],
  };
}

function toWireItem(item: ResponsesItem): Readonly<Record<string, unknown>> {
  if (item.type === 'message') {
    return {
      type: 'message',
      id: item.id,
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text: item.text, annotations: [] }],
    };
  }

  if (item.type === 'refusal') {
    return {
      type: 'message',
      id: item.id,
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'refusal', refusal: item.refusal }],
    };
  }

  if (item.type === 'function_call') {
    return {
      type: 'function_call',
      id: item.id,
      call_id: item.callID,
      name: item.name,
      arguments: JSON.stringify(item.input),
      status: 'completed',
    };
  }

  return {
    type: 'reasoning',
    id: item.id,
    summary: [{ type: 'summary_text', text: item.summary }],
    encrypted_content: item.encrypted,
  };
}
