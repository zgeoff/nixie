import type { HealthCheck } from '@heynixie/kernel';
import type { HealthStatus } from './types.ts';

interface WeighedPart extends Pick<HealthCheck, 'weight'> {
  readonly isReady: boolean;
}

// A required part that fails makes the whole unready, and a dependency degrades it. Advice changes
// neither.
export function pickStatus(parts: readonly WeighedPart[]): HealthStatus {
  const failing = new Set(parts.filter((part) => !part.isReady).map((part) => part.weight));

  if (failing.has('required')) {
    return 'unready';
  }

  return failing.has('dependency') ? 'degraded' : 'ready';
}
