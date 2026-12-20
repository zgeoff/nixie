import type { Import } from '@heynixie/kernel';
import type { Actors, NixieRole } from '../start/types.ts';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';

export interface StarterRulePoints {
  // Runs after each starter rule commits, so a test can stop the install part way.
  readonly afterStarterRule?: () => Promise<void>;
}

// The import that writes each starter rule as yours. It reads the actors as it runs, once the
// installation has them. Throws on a rule that ends other than done, so the installation is never
// switched on without a way to sign in.
export function makeStarterRules(
  readActors: () => Actors,
  points: StarterRulePoints = {},
): Import<NixieRole> {
  return async (into) => {
    for (const body of buildNixieStarterRules(readActors())) {
      const written = await into.act('owner', 'rules.change', { kind: 'write', body });

      if (written.kind !== 'done') {
        throw new StarterRuleError(body.name, written.kind);
      }

      await points.afterStarterRule?.();
    }
  };
}

// A starter rule that ended other than done.
export class StarterRuleError extends Error {
  constructor(rule: string, ended: string) {
    super(`the starter rule ${rule} ended ${ended}`);

    this.name = 'StarterRuleError';
  }
}
