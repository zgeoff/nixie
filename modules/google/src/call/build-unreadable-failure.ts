import type { ConnectorFailure } from '@heynixie/tools/definition';

export function buildUnreadableFailure(detail: string): ConnectorFailure {
  return { code: 'failed', detail };
}
