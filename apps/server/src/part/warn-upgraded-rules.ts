import type { RuleInForceEntry } from '@heynixie/definitions';
import { readRulesInForce } from '@heynixie/definitions';
import { isAddressPattern } from '@heynixie/policy/rules';
import type { ServerParts } from '../types';

// Says at the start which rules in force cover email addresses, and that installs ask until a rule
// allows them. Rules that arrived through an approval are in force too, so they are listed.
export async function warnUpgradedRules(
  parts: Pick<ServerParts, 'context' | 'log'>,
): Promise<void> {
  const rules = await readRulesInForce(parts.context.log.writer.db);

  const findings = collectUpgradedRules(rules);

  if (findings.addressRuleIDs.length > 0) {
    parts.log(
      'policy.rules_cover_addresses',
      {
        ruleIDs: findings.addressRuleIDs.join(', '),
        action: 'Narrow each rule whose * pattern covers more addresses than you want',
      },
      'warn',
    );
  }

  if (findings.isInstallRuleMissing) {
    parts.log(
      'policy.package_installs_ask',
      { action: 'Add allow-package-installs from the starter rules, so installs stop asking' },
      'warn',
    );
  }
}

const installTool = 'device.add_package';

interface UpgradedRuleFindings {
  // the allow rules with a destination pattern that holds a `*` and can match an email address
  readonly addressRuleIDs: readonly string[];

  // true when no allow rule names the package install tool, so each install asks
  readonly isInstallRuleMissing: boolean;
}

// What the upgrade changed for the rules in force: a `*` pattern in an allow rule covers addresses
// now, and an install needs a rule that allows it.
function collectUpgradedRules(rules: readonly RuleInForceEntry[]): UpgradedRuleFindings {
  const allowing = rules.filter((entry) => entry.rule.rule.outcome === 'allow');

  return {
    addressRuleIDs: allowing
      .filter((entry) =>
        (entry.rule.rule.destinations ?? []).some((pattern) => isAddressPattern(pattern)),
      )
      .map((entry) => entry.ruleID),
    isInstallRuleMissing: !allowing.some((entry) =>
      (entry.rule.rule.tools ?? []).includes(installTool),
    ),
  };
}
