import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { modelRequestEndedCodec } from '../transcript/model-request-ended-codec';

type RequestEndedPayload = ReturnType<typeof modelRequestEndedCodec.decode>;

interface RequestEndedOverrides {
  readonly sequence?: number;
  readonly request?: number;
  readonly outcome?: RequestEndedPayload['outcome'];
  readonly error?: RequestEndedPayload['error'];
}

// A request that a kill cut, with an estimate of its usage, unless a test gives another end.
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
      usage: {
        uncachedInputTokens: 820,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
      isEstimated: true,
    }),
    erasable: { status: 'readable', fields: {} },
  });
}
