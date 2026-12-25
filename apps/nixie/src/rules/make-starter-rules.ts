import type { Import } from '@heynixie/kernel';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import type { Actors, NixieRole } from '../start/types.ts';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';

// Checked against what is installed, because an import acts by any name.
const WRITE_RULE = 'rules.change' satisfies keyof NixieOperations;

// The import that writes each starter rule as yours. Throws on a rule that ends other than done, so the installation is never
// switched on without a way to sign in.
export function makeStarterRules(actors: Actors, solverHost: string | null): Import<NixieRole> {
  return async (into) => {
    for (const body of buildNixieStarterRules(actors, solverHost)) {
      const written = await into.act('owner', WRITE_RULE, { kind: 'write', body });

      if (written.kind !== 'done') {
        throw new StarterRuleError(body.name, written.kind);
      }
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
