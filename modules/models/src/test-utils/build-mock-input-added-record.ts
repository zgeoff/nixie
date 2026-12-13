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
  readonly skillsShown?: { name: string; skillHash: string }[];

  // an images record's markers name their record, and an inbox record's name only a place
  readonly markers?: { record?: number; place: number; text: string }[];
}

export function buildMockInputAddedRecord(overrides: InputAddedOverrides = {}): LogRecord {
  const payload = overrides.payload ?? { source: 'notice' };
  const isImages = payload.source === 'images';
  const markers = overrides.markers ?? (isImages ? [] : undefined);

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 2,
    kind: 'model.input_added',
    thread: 'conversation',
    payload: modelInputAddedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      ...payload,
    }),
    erasable: {
      status: 'readable',
      fields: {
        messages:
          overrides.messages ??
          (isImages
            ? []
            : [{ role: 'user', content: [{ type: 'text', text: 'Older images were left out.' }] }]),
        ...(overrides.skillsShown === undefined ? {} : { skillsShown: overrides.skillsShown }),
        ...(markers === undefined ? {} : { markers }),
      },
    },
  });
}
