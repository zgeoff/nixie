import type { ActorRole } from '../host/types.ts';
import { findStoredIssue } from './find-stored-issue.ts';
import type { ActorChanges, ActorFacts, InstallationRefusal } from './types.ts';

// Keeps every stored ID. A new ID is minted only for a role the installation has never stored, so a
// lost row refuses instead of coming back as someone new.
export function pickActorChanges(facts: ActorFacts): ActorChanges | InstallationRefusal {
  const issue = findDeclaredIssue(facts.declared) ?? findStoredIssue(facts);

  if (issue !== null) {
    return issue;
  }

  const stored = new Map(facts.stored.map((actor) => [actor.role, actor]));
  const recorded = new Map(facts.recorded.map((actor) => [actor.role, actor.id]));
  const declared = new Set(facts.declared.map((role) => role.role));

  // A lost row for a role the plan no longer declares waits until a plan declares it again.
  const lost = facts.recorded.find((actor) => declared.has(actor.role) && !stored.has(actor.role));

  if (lost !== undefined) {
    return {
      kind: 'refused',
      reason: 'actors',
      detail: `the actor for the role ${lost.role} is gone from the store; restore the store from a backup`,
    };
  }

  const mint = facts.declared.filter((role) => !stored.has(role.role) && !recorded.has(role.role));

  const relabel = facts.declared.filter((role) => {
    const row = stored.get(role.role);

    return row !== undefined && row.label !== role.label;
  });

  return {
    kind: 'changes',
    mint,
    relabel,
    recorded: facts.recorded,
  };
}

function findDeclaredIssue(declared: readonly ActorRole[]): InstallationRefusal | null {
  if (declared.length === 0) {
    return {
      kind: 'refused',
      reason: 'installation',
      detail: 'declare at least one actor role',
    };
  }

  const roles = declared.map((role) => role.role);
  const repeated = roles.find((role, index) => roles.indexOf(role) !== index);

  if (repeated !== undefined) {
    return {
      kind: 'refused',
      reason: 'installation',
      detail: `the role ${repeated} is declared twice`,
    };
  }

  return null;
}
