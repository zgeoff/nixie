import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import type { InputMessage } from '@heynixie/wire/loop';
import type { z } from 'zod';
import type { inputAddedPayloadSchema } from '../transcript/model-input-added-codec';
import { modelInputAddedCodec } from '../transcript/model-input-added-codec';

type InputAddedPayload = z.input<typeof inputAddedPayloadSchema>;

type InputSource = InputAddedPayload extends infer Payload
  ? Payload extends unknown
    ? Omit<Payload, 'model' | 'profile'>
    : never
  : never;

interface InputAddedOverrides {
  readonly sequence?: number;
  readonly payload?: InputSource;
  readonly messages?: InputMessage[];
  readonly markers?: { record: number; place: number; text: string }[];
}

export function buildMockInputAddedRecord(overrides: InputAddedOverrides = {}): LogRecord {
  return buildMockLogRecord({
    sequence: overrides.sequence ?? 2,
    kind: 'model.input_added',
    thread: 'conversation',
    payload: modelInputAddedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      ...(overrides.payload ?? { source: 'notice' }),
    }),
    erasable: {
      status: 'readable',
      fields: {
        messages: overrides.messages ?? [
          { role: 'user', content: [{ type: 'text', text: 'Older images were left out.' }] },
        ],
        ...(overrides.markers === undefined ? {} : { markers: overrides.markers }),
      },
    },
  });
}
