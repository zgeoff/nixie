import type { NixieModelDeps } from '../start/types.ts';

// The providers that a test connects, and the model that the conversation then runs on.
export type TestModels = Required<Pick<NixieModelDeps, 'providers' | 'first'>>;

export interface TestModelOptions {
  readonly baseURL: string;
  readonly model: string;
  readonly effort: 'low' | 'medium';
  readonly contextWindow: number;
  readonly plan?: boolean;
}
