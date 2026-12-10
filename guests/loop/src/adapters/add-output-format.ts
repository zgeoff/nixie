import type { JSONObject } from '@heynixie/wire/loop';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';

export type OutputAPI = 'anthropic-messages' | 'openai-responses';

// The provider package has no option that asks for an answer that fits a schema, so the adapter
// adds each API's own field to the request body the package built, beside the fields it holds.
export function addOutputFormat(
  api: OutputAPI,
  payload: unknown,
  schema: JSONObject,
): Record<string, unknown> {
  if (!isRecord(payload)) {
    throw new TypeError('the provider package built a request body that is not an object');
  }

  return match(api)
    .with('anthropic-messages', () => ({
      ...payload,
      output_config: {
        ...readObject(payload['output_config']),
        format: { type: 'json_schema', schema },
      },
    }))
    .with('openai-responses', () => ({
      ...payload,
      text: {
        ...readObject(payload['text']),
        format: { type: 'json_schema', name: 'output', schema, strict: true },
      },
    }))
    .exhaustive();
}

function readObject(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
