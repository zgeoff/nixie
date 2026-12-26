import type { ScriptedBody } from '../types.ts';

interface ToolCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly result: string;
}

// A request that holds each call and its result, in order.
export function buildScriptedBody(calls: readonly ToolCall[]): ScriptedBody {
  return {
    messages: calls.flatMap((call, index) => [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: `call-${String(index)}`, name: call.name, input: call.input },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: `call-${String(index)}`, content: call.result },
        ],
      },
    ]),
  };
}
