import type { RuleInForceEntry } from '@heynixie/definitions';
import { readRulesInForce } from '@heynixie/definitions';
import type { LapsedMemoryProposal } from '@heynixie/memory';
import { isAddressPattern } from '@heynixie/policy/rules';
import type { ServerParts } from '../types';

interface UpgradedMemory {
  readonly lapseOpenProposals: () => Promise<readonly LapsedMemoryProposal[]>;
}

// Says at the start which rules in force cover email addresses, that installs and memory writes ask
// until a rule allows them, and which memory proposals the upgrade lapsed. Rules that arrived
// through an approval are in force too, so they are listed.
export async function warnUpgradedRules(
  parts: Pick<ServerParts, 'context' | 'log'>,
  memory: UpgradedMemory,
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

  if (findings.isMemoryRuleMissing) {
    parts.log(
      'policy.memory_writes_ask',
      { action: 'Add allow-memory-writes from the starter rules, so memory writes stop asking' },
      'warn',
    );
  }

  const lapsed = await memory.lapseOpenProposals();

  if (lapsed.length > 0) {
    parts.log(
      'memory.proposals_lapsed',
      {
        proposals: lapsed.map((proposal) => describeLapsedProposal(proposal)).join('; '),
        action: 'Ask nixie to write each fact again if you still want it kept',
      },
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

  // true when no allow rule names a memory tool or the memory_write effect, so each memory write
  // asks
  readonly isMemoryRuleMissing: boolean;
}

// What the upgrade changed for the rules in force: a `*` pattern in an allow rule covers addresses
// now, and an install and a memory write each need a rule that allows them.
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
    isMemoryRuleMissing: !allowing.some(
      (entry) =>
        (entry.rule.rule.effects ?? []).includes('memory_write') ||
        (entry.rule.rule.tools ?? []).some((tool) => tool === '*' || tool.startsWith('memory.')),
    ),
  };
}

// The most characters of a lapsed proposal's text that the notice shows.
const shownTextLength = 120;

function describeLapsedProposal(proposal: LapsedMemoryProposal): string {
  const text = proposal.text;

  return text === null
    ? `${proposal.shortID} ${proposal.operation}`
    : `${proposal.shortID} ${proposal.operation} "${text.slice(0, shownTextLength)}"`;
}
