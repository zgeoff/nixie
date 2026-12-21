import type { Feature, Service } from '../types.ts';

// The features and services a test's host started with.
export interface CapabilityPlan {
  readonly features: readonly Feature[];
  readonly services?: readonly Service[];
}
