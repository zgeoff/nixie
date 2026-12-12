import type { RuleInForceEntry } from '@heynixie/definitions';
import {
  readDefinitionDestinations,
  readDefinitionsInForce,
  readRulesInForce,
} from '@heynixie/definitions';
import type { LapsedMemoryProposal } from '@heynixie/memory';
import { isAddressPattern, isToolMatch } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import type { ServerParts } from '../types';
import type { Tools } from './tools';

interface UpgradedMemory {
  readonly listOpenProposals: () => Promise<readonly LapsedMemoryProposal[]>;
  readonly lapseOpenProposals: () => Promise<void>;
}

// Says at the start which rules in force cover email addresses, that installs and memory writes ask
// until a rule allows them, and which memory proposals the upgrade lapsed. Rules that arrived
// through an approval are in force too, so they are listed.
export async function warnUpgradedRules(
  parts: Pick<ServerParts, 'context' | 'log'> & { readonly tools: Pick<Tools, 'definitions'> },
  memory: UpgradedMemory,
): Promise<void> {
  const rules = await readRulesInForce(parts.context.log.writer.db);

  const memoryWriteTools = parts.tools.definitions
    .filter((definition) => definition.declaration.effects.includes('memory_write'))
    .map((definition) => definition.name);

  const findings = collectUpgradedRules(rules, memoryWriteTools);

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

  const taskIDs = await readAddressTaskIDs(parts.context.log.writer.db);

  if (taskIDs.length > 0) {
    parts.log(
      'policy.tasks_cover_addresses',
      {
        definitionIDs: taskIDs.join(', '),
        action:
          'Narrow the destinations of each task whose * pattern covers more addresses than you want',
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

  // The notice goes first, so a stop between the two leaves the proposals open and the next start
  // lists them again. The lines hold no proposal text, since a log line holds envelope fields only.
  const listed = await memory.listOpenProposals();

  const open = listed.flatMap((proposal) =>
    proposal.shortID === null ? [] : [`${proposal.shortID} ${proposal.operation}`],
  );

  const orphaned = listed.filter((proposal) => proposal.shortID === null);

  if (open.length > 0) {
    parts.log(
      'memory.proposals_lapsed',
      {
        proposals: open.join('; '),
        action:
          'Read the note each lapse left in the conversation, which holds the fact to write again',
      },
      'warn',
    );
  }

  if (orphaned.length > 0) {
    parts.log(
      'memory.proposals_closed',
      {
        proposalIDs: orphaned.map((proposal) => proposal.proposalID).join(', '),
        action: 'None: nixie closed each memory proposal whose approval row was gone',
      },
      'warn',
    );
  }

  await memory.lapseOpenProposals();
}

interface UpgradedRuleFindings {
  // the allow rules with a destination pattern that holds a `*` and can match an email address
  readonly addressRuleIDs: readonly string[];

  // true when no allow rule names the package install tool, so each install asks
  readonly isInstallRuleMissing: boolean;

  // true when no allow rule names a memory tool or the memory_write effect, so each memory write
  // asks
  readonly isMemoryRuleMissing: boolean;
}

const installTool = 'device.add_package';

// What the upgrade changed for the rules in force: a `*` pattern in an allow rule covers addresses
// now, and an install and a memory write each need a rule that allows them.
function collectUpgradedRules(
  rules: readonly RuleInForceEntry[],
  memoryWriteTools: readonly string[],
): UpgradedRuleFindings {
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
        (entry.rule.rule.tools ?? []).some((pattern) =>
          memoryWriteTools.some((tool) => isToolMatch(pattern, tool)),
        ),
    ),
  };
}

// The task definitions in force whose destinations hold a `*` pattern that can match an email
// address, which `@task` lets a call of the task reach.
async function readAddressTaskIDs(db: Kysely<unknown>): Promise<readonly string[]> {
  const inForce = await readDefinitionsInForce(db);

  const found: string[] = [];

  for (const task of inForce?.tasks ?? []) {
    const destinations = await readDefinitionDestinations(db, task.hash);

    if (destinations.some((pattern) => isAddressPattern(pattern))) {
      found.push(task.id);
    }
  }

  return found.toSorted();
}
