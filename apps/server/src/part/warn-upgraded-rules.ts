import type { RuleInForceEntry } from '@heynixie/definitions';
import {
  readDefinitionDestinations,
  readDefinitionsInForce,
  readRulesInForce,
} from '@heynixie/definitions';
import type { LapsedMemoryProposal } from '@heynixie/memory';
import { isAddressPattern } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import type { ServerParts } from '../types';

interface UpgradedMemory {
  readonly listOpenProposals: () => Promise<readonly LapsedMemoryProposal[]>;
  readonly lapseOpenProposals: () => Promise<void>;
}

// Says at the start which rules in force cover email addresses, and which memory proposals the
// upgrade lapsed. Rules that arrived through an approval are in force too, so they are listed.
export async function warnUpgradedRules(
  parts: Pick<ServerParts, 'context' | 'log'>,
  memory: UpgradedMemory,
): Promise<void> {
  const rules = await readRulesInForce(parts.context.log.writer.db);

  const addressRuleIDs = collectAddressRuleIDs(rules);

  if (addressRuleIDs.length > 0) {
    parts.log(
      'policy.rules_cover_addresses',
      {
        ruleIDs: addressRuleIDs.join(', '),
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

// The allow rules with a destination pattern that holds a `*` and can match an email address.
function collectAddressRuleIDs(rules: readonly RuleInForceEntry[]): readonly string[] {
  return rules
    .filter((entry) => entry.rule.rule.outcome === 'allow')
    .filter((entry) =>
      (entry.rule.rule.destinations ?? []).some((pattern) => isAddressPattern(pattern)),
    )
    .map((entry) => entry.ruleID);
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
