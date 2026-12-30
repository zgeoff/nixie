import type { ActionResult } from '@heynixie/kernel';
import type { RuleInput } from '@heynixie/rules';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import type { NixieRole } from '../start/types.ts';

// Checked against what is installed, because setup takes operation names as strings.
const WRITE_RULE = 'rules.change' satisfies keyof NixieOperations;

// Only a rule of yours may waive a question that always asks. Stop setup if a starter rule would
// waive one, or if writing any rule fails, because sign-in depends on the starter rules.
export function makeStarterRules(bodies: readonly RuleInput[], alwaysAsk: readonly string[]) {
  return async (
    act: (role: NixieRole, operation: string, input: unknown) => Promise<ActionResult>,
  ) => {
    for (const body of bodies) {
      const lifted = findLiftedQuestion(body, alwaysAsk);

      if (lifted !== null) {
        throw new StarterRuleError(body.name, `would allow ${lifted} without asking you`);
      }

      const written = await act('owner', WRITE_RULE, { kind: 'write', body });

      if (written.kind !== 'done') {
        throw new StarterRuleError(body.name, `ended ${written.kind}`);
      }
    }
  };
}

// What the rule would allow though it always asks, or null.
function findLiftedQuestion(body: RuleInput, alwaysAsk: readonly string[]): string | null {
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
