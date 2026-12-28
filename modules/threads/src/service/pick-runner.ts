import type { Scope } from '@heynixie/kernel';
import { runnerKey } from '../runners/runner-key.ts';
import type { Runnable } from '../runners/runner-key.ts';
import type { StepDeps } from '../steps/run-step.ts';

// The runner's feature binding and options, read once the host has bound the use.
export function pickRunner(use: Runnable<Scope>): Pick<StepDeps, 'binding' | 'options'> {
  const runner = use[runnerKey];

  return { binding: runner.getBinding(), options: runner.options };
}
