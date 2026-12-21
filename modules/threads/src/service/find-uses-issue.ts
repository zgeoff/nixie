import type { InstalledUse } from '@heynixie/kernel';
import { isRunnable } from '../runners/runner-key.ts';

// Why the service refuses its uses, or null: a feature runs a kind of thread that no row of the
// capabilities table names, or a feature lists two runners.
export function findUsesIssue(
  uses: readonly InstalledUse[],
  operationsFor: (kind: string) => readonly string[],
): string | null {
  const runners: string[] = [];

  for (const installed of uses) {
    const use: object = installed.use;

    if (!isRunnable(use)) {
      continue;
    }

    const kind = installed.feature;

    if (operationsFor(kind).length === 0) {
      return `${installed.feature} runs threads of the kind ${kind}, which no row of the capabilities table names`;
    }

    if (runners.includes(installed.feature)) {
      return `${installed.feature} lists two runners; list one`;
    }

    runners.push(installed.feature);
  }

  return null;
}
