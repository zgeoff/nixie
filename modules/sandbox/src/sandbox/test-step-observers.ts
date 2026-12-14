import type { SandboxSpec } from '../types';

// Only the in-process test adapter registers an observer. Tests can inspect a step while the
// model waits. A request to the guest never carries its host's tool route.
export const testStepObservers = new WeakMap<
  SandboxSpec,
  {
    onStep: (token: string) => void;
    onResult: (name: string, result: string) => void;
  }
>();
