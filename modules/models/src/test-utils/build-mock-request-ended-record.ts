import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { modelRequestEndedCodec } from '../transcript/model-request-ended-codec';

type RequestEndedPayload = ReturnType<typeof modelRequestEndedCodec.decode>;

interface RequestEndedOverrides {
  readonly sequence?: number;
  readonly request?: number;
  readonly outcome?: RequestEndedPayload['outcome'];
  readonly error?: RequestEndedPayload['error'];
  readonly usage?: RequestEndedPayload['usage'];
}

// A request that a kill cut, which holds no usage, unless a test gives another end or a usage.
export function buildMockRequestEndedRecord(overrides: RequestEndedOverrides = {}): LogRecord {
  const outcome = overrides.outcome ?? 'interrupted';

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 3,
    kind: 'model.request_ended',
    thread: 'conversation',
    payload: modelRequestEndedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: overrides.request ?? 2,
      outcome,
      ...(overrides.error === undefined ? {} : { error: overrides.error }),
      ...(overrides.usage === undefined ? {} : { usage: overrides.usage }),
    }),
    erasable: { status: 'readable', fields: {} },
  });
}
