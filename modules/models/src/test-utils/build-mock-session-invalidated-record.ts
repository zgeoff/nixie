import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { modelSessionInvalidatedCodec } from '../session/model-session-invalidated-codec';

interface SessionInvalidatedOverrides {
  readonly sequence?: number;

  // absent, as a forget writes it
  readonly scope?: 'task_end' | 'transcript';
}

export function buildMockSessionInvalidatedRecord(
  overrides: SessionInvalidatedOverrides = {},
): LogRecord {
  const payload = overrides.scope === undefined ? {} : { scope: overrides.scope };

  return buildMockLogRecord({
    sequence: overrides.sequence ?? 2,
    kind: 'model.session_invalidated',
    thread: 'conversation',
    payload: modelSessionInvalidatedCodec.encode(payload),
  });
}
