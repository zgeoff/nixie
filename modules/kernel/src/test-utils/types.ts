import type { AnyFeature, Service } from '../types.ts';

// The features and services a test's host started with.
export interface CapabilityPlan {
  readonly features: readonly AnyFeature[];
  readonly services?: readonly Service[];
}
