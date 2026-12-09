import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { modelRequestStartedCodec } from '../transcript/model-request-started-codec';

interface RequestStartedOverrides {
  readonly sequence?: number;
  readonly purpose?: 'turn' | 'compaction';
  readonly stepKey?: string;
}

export function buildMockRequestStartedRecord(overrides: RequestStartedOverrides = {}): LogRecord {
  const stepKey = overrides.stepKey ?? 'conversation:1';

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 2,
    kind: 'model.request_started',
    thread: 'conversation',
    stepKey,
    payload: modelRequestStartedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      purpose: overrides.purpose ?? 'turn',
      stepKey,
      inputHash: 'a1'.repeat(32),
      inputBytes: 2048,
    }),
  });
}
