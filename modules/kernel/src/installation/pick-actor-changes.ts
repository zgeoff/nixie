import invariant from 'tiny-invariant';
import type { ActorRole, ImportedActor } from '../host/types.ts';
import type { ActorChanges, InstallationRefusal, RecordedActor } from './types.ts';

export interface ActorFacts {
  readonly declared: readonly ActorRole[];
  readonly imported: readonly ImportedActor[];
  readonly stored: readonly ImportedActor[];

  // Every actor the installation has stored, even one whose row is gone.
  readonly recorded: readonly RecordedActor[];
}

// Keeps every stored ID. A new ID is minted only for a role the installation has never stored, so a
// lost row refuses instead of coming back as someone new; only an imported actor with the recorded
// ID restores it.
export function pickActorChanges(facts: ActorFacts): ActorChanges | InstallationRefusal {
  const issue =
    findDeclaredIssue(facts.declared) ?? findImportedIssue(facts) ?? findStoredIssue(facts);

  if (issue !== null) {
    return issue;
  }

  const stored = new Map(facts.stored.map((actor) => [actor.role, actor]));
  const imported = new Map(facts.imported.map((actor) => [actor.role, actor]));
  const recorded = new Map(facts.recorded.map((actor) => [actor.role, actor.id]));
  const declared = new Set(facts.declared.map((role) => role.role));

  // A lost row for a role the plan no longer declares waits until a plan declares it again.
  const lost = facts.recorded.find(
    (actor) => declared.has(actor.role) && !stored.has(actor.role) && !imported.has(actor.role),
  );

  if (lost !== undefined) {
    return refuseActors(
      `the actor for the role ${lost.role} is gone from the store; restore it from a backup, or start with its ID as an imported actor`,
    );
  }

  const changed = facts.imported.find((actor) => {
    const row = stored.get(actor.role);

    return row !== undefined && row.id !== actor.id;
  });

  if (changed !== undefined) {
    return refuseActors(`the store keeps another ID for the role ${changed.role}`);
  }

  const insert = facts.imported.filter((actor) => !stored.has(actor.role));

  const misrestored = insert.find((actor) => {
    const id = recorded.get(actor.role);

    return id !== undefined && id !== actor.id;
  });

  if (misrestored !== undefined) {
    return refuseActors(
      `the imported ID for the role ${misrestored.role} is not the one this installation recorded`,
    );
  }

  const taken = new Set([
    ...facts.stored.map((actor) => actor.id),
    ...facts.recorded.filter((actor) => !imported.has(actor.role)).map((actor) => actor.id),
  ]);

  const reused = insert.find((actor) => taken.has(actor.id));

  if (reused !== undefined) {
    return refuseActors(`the ID given for the role ${reused.role} belongs to another role`);
  }

  const mint = facts.declared.filter(
    (role) => !stored.has(role.role) && !imported.has(role.role) && !recorded.has(role.role),
  );

  const relabel = facts.declared.filter((role) => {
    const row = stored.get(role.role);

    return row !== undefined && row.label !== role.label;
  });

  const labels = new Map(facts.declared.map((role) => [role.role, role.label]));

  return {
    kind: 'changes',
    insert: insert.map((actor) => ({
      role: actor.role,
      id: actor.id,
      label: getLabel(labels, actor.role),
    })),
    mint,
    relabel,
    recorded: [
      ...facts.recorded,
      ...insert
        .filter((actor) => !recorded.has(actor.role))
        .map((actor) => ({ role: actor.role, id: actor.id })),
    ],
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

function findImportedIssue(facts: ActorFacts): InstallationRefusal | null {
  const declared = new Set(facts.declared.map((role) => role.role));

  const stray = facts.imported.find((actor) => !declared.has(actor.role));

  if (stray !== undefined) {
    return refuseActors(`the imported role ${stray.role} is not one this distribution declares`);
  }

  const roles = facts.imported.map((actor) => actor.role);
  const ids = facts.imported.map((actor) => actor.id);
  const repeatedRole = roles.find((role, index) => roles.indexOf(role) !== index);

  if (repeatedRole !== undefined) {
    return refuseActors(`the role ${repeatedRole} is imported twice`);
  }

  const repeatedID = facts.imported.find((actor, index) => ids.indexOf(actor.id) !== index);

  if (repeatedID !== undefined) {
    return refuseActors(`the role ${repeatedID.role} is imported with an ID another role has`);
  }

  return null;
}

function refuseActors(detail: string): InstallationRefusal {
  return { kind: 'refused', reason: 'actors', detail };
}

// Every stored row must be one the installation recorded, with the ID it recorded.
function findStoredIssue(facts: ActorFacts): InstallationRefusal | null {
  const recorded = new Map(facts.recorded.map((actor) => [actor.role, actor.id]));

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

function getLabel(labels: ReadonlyMap<string, string>, role: string): string {
  const label = labels.get(role);

  invariant(label !== undefined, 'an imported role is always declared');

  return label;
}
