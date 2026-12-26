import type { Import } from '@heynixie/kernel';
import type { RuleBody } from '@heynixie/rules';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import type { NixieRole } from '../start/types.ts';

// Checked against what is installed, because an import acts by any name.
const WRITE_RULE = 'rules.change' satisfies keyof NixieOperations;

// The import that writes each starter rule as yours. Throws on a rule that would lift a question that
// always asks, because only a rule you wrote yourself may, and on one that ends other than done, so the
// installation is never switched on without a way to sign in.
export function makeStarterRules(
  bodies: readonly RuleBody[],
  alwaysAsk: readonly string[],
): Import<NixieRole> {
  return async (into) => {
    for (const body of bodies) {
      const lifted = findLiftedQuestion(body, alwaysAsk);

      if (lifted !== null) {
        throw new StarterRuleError(body.name, `would allow ${lifted} without asking you`);
      }

      const written = await into.act('owner', WRITE_RULE, { kind: 'write', body });

      if (written.kind !== 'done') {
        throw new StarterRuleError(body.name, `ended ${written.kind}`);
      }
    }
  };
}

// What the rule would allow though it always asks, or null.
function findLiftedQuestion(body: RuleBody, alwaysAsk: readonly string[]): string | null {
  if (body.ruling !== 'allow') {
    return null;
  }

  if (body.impact?.widensAccess === true) {
    return 'what lets nixie do more';
  }

  return body.effects?.find((effect) => alwaysAsk.includes(effect)) ?? null;
}

// A starter rule that may not ship, or that ended other than done.
export class StarterRuleError extends Error {
  constructor(rule: string, issue: string) {
    super(`the starter rule ${rule} ${issue}`);

    this.name = 'StarterRuleError';
  }
}
