import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import type { InputMessage } from '@heynixie/wire/loop';
import { modelInputAddedCodec } from '../transcript/model-input-added-codec';

type InputSource = Parameters<typeof modelInputAddedCodec.encode>[0]['source'];

interface InputAddedOverrides {
  readonly sequence?: number;
  readonly source?: InputSource;
  readonly messages?: InputMessage[];
  readonly markers?: { record: number; place: number; text: string }[];
}

// A notice input with one user message and no markers, with its fields readable.
export function buildMockInputAddedRecord(overrides: InputAddedOverrides = {}): LogRecord {
  return buildMockLogRecord({
    sequence: overrides.sequence ?? 2,
    kind: 'model.input_added',
    thread: 'conversation',
    payload: modelInputAddedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: overrides.source ?? { kind: 'notice' },
    }),
    erasable: {
      status: 'readable',
      fields: {
        messages: overrides.messages ?? [
          { role: 'user', content: [{ type: 'text', text: 'Older images were left out.' }] },
        ],
        markers: overrides.markers ?? [],
      },
    },
  });
}
