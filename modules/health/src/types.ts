import type { Clock, HealthCheck, HealthPort } from '@heynixie/kernel';
import type { z } from 'zod';
import type { createHealth } from './create-health.ts';
import type { healthReportSchema } from './health-report-schema.ts';

export interface HealthOptions {
  // Each part's name is its own.
  readonly checks: readonly HealthCheck[];

  // The host's own clock, which tells how old an answer is.
  readonly clock: Clock;
}

// The status of the whole of nixie, and each part in the order its check was given.
export type HealthReport = z.output<typeof healthReportSchema>;

export type Health = ReturnType<typeof createHealth>;

export type HealthStatus = ReturnType<HealthPort['readStatus']>;
