import type { ActorRole } from '../host/types.ts';
import { DAMAGED_DETAIL } from './read-installation-facts.ts';
import type { ActorChanges, InstallationRefusal, RecordedActor, StoredActor } from './types.ts';

export interface ActorFacts {
  readonly declared: readonly ActorRole[];
  readonly stored: readonly StoredActor[];

  // Every actor the installation has stored, even one whose row is gone.
  readonly recorded: readonly RecordedActor[];
}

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
    return refuseActors(
      `the actor for the role ${lost.role} is gone from the store; restore the store from a backup`,
    );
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

// Every stored row must be one the installation recorded, with the ID it recorded.
export function findStoredIssue(
  facts: Pick<ActorFacts, 'stored' | 'recorded'>,
): InstallationRefusal | null {
  const recorded = new Map<string, string>();
  const roles = new Map<string, string>();

  for (const actor of facts.recorded) {
    const id = recorded.get(actor.role);
    const role = roles.get(actor.id);

    if ((id !== undefined && id !== actor.id) || (role !== undefined && role !== actor.role)) {
      return { kind: 'refused', reason: 'installation', detail: DAMAGED_DETAIL };
    }

    recorded.set(actor.role, actor.id);
    roles.set(actor.id, actor.role);
  }

  const unrecorded = facts.stored.find((actor) => !recorded.has(actor.role));

  if (unrecorded !== undefined) {
    return refuseActors(
      `the store holds an actor for the role ${unrecorded.role} that the installation never recorded; restore the store from a backup`,
    );
  }

  const altered = facts.stored.find((actor) => recorded.get(actor.role) !== actor.id);

  if (altered !== undefined) {
    return refuseActors(
      `the store holds another ID for the role ${altered.role} than the installation recorded; restore the store from a backup`,
    );
  }

  return null;
}

function refuseActors(detail: string): InstallationRefusal {
  return { kind: 'refused', reason: 'actors', detail };
}
