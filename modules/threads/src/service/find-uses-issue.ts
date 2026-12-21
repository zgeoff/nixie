import { isBroughtReach } from '@heynixie/kernel';
import type { InstalledUse } from '@heynixie/kernel';
import { isRunnable } from '../runners/runner-key.ts';
import type { AnyMessageType } from '../types.ts';
import { attachKey, pickAttachable } from './attach-key.ts';

// Why the service refuses its uses, or null: a feature runs a kind of thread that no row of the
// capabilities table names, a feature lists two runners, or a feature declares one name for two
// message types.
export function findUsesIssue(
  uses: readonly InstalledUse[],
  operationsFor: (kind: string) => readonly string[],
): string | null {
  const runners: string[] = [];

  const types = new Map<string, AnyMessageType>();

  for (const installed of uses) {
    for (const [name, type] of Object.entries(pickAttachable(installed)[attachKey].types)) {
      const stored = `${installed.feature}.${name}`;
      const known = types.get(stored);

      if (known !== undefined && known !== type) {
        return `${installed.feature} declares the message type ${name} twice; declare it once`;
      }

      types.set(stored, type);
    }

    const use: object = installed.use;

    if (!isRunnable(use)) {
      continue;
    }

    const kind = installed.feature;

    // What features bring reaches a kind only beside a row of its own.
    if (operationsFor(kind).every((name) => isBroughtReach(name))) {
      return `${installed.feature} runs threads of the kind ${kind}, which no row of the capabilities table names`;
    }

    if (runners.includes(installed.feature)) {
      return `${installed.feature} lists two runners; list one`;
    }

    runners.push(installed.feature);
  }

  return null;
}
