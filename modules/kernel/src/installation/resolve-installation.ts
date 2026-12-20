import type { WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { EventLog } from '../core-tier/types.ts';
import type { ActorRole, ImportedActor } from '../host/types.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { Actor, IDSource } from '../types.ts';
import { pickActorChanges } from './pick-actor-changes.ts';
import { pickInstallationGate } from './pick-installation-gate.ts';
import { pickInstallationState } from './pick-installation-state.ts';
import { readInstallationFacts } from './read-installation-facts.ts';
import type { InstallationRefusal, InstallationStep } from './types.ts';

export interface InstallationRequest {
  readonly step: InstallationStep;
  readonly declared: readonly ActorRole[];
  readonly imported: readonly ImportedActor[];
  readonly nowMs: number;
  readonly ids: IDSource;
}

export interface ResolvedInstallation {
  readonly kind: 'resolved';
  readonly installationID: string;
  readonly state: 'staged' | 'active';

  // Each declared role's actor.
  readonly actors: ReadonlyMap<string, Actor>;
}

// Runs before anything else writes: refuses a store in the wrong state for the step, creates the
// installation on an empty store and binds the key there, and mints actors only for a new
// installation. A refusal has written nothing.
export async function resolveInstallation(
  tx: WriteTransaction,
  log: EventLog,
  request: InstallationRequest,
  keyBound: boolean,
): Promise<ResolvedInstallation | InstallationRefusal> {
  const read = await readInstallationFacts(tx, log, keyBound);

  if (read.kind === 'refused') {
    return read;
  }

  const facts = read.facts;
  const stored = read.stored;
  const state = pickInstallationState(facts);
  const gate = pickInstallationGate(request.step, state, facts.row?.installationID ?? null);

  if (gate.kind === 'refused') {
    return gate;
  }

  const changes = pickActorChanges({
    declared: request.declared,
    imported: request.imported,
    stored,
    recorded: facts.row?.actors ?? [],
  });

  if (changes.kind === 'refused') {
    return changes;
  }

  // Only creating an installation makes actors, so a start never meets someone new.
  const [unmade] = gate.kind === 'create' ? [] : changes.mint;

  if (unmade !== undefined) {
    return {
      kind: 'refused',
      reason: 'actors',
      detail: `the installation has no actor for the role ${unmade.role}; create a new installation, or import one that holds the role`,
    };
  }

  const db = KERNEL_OWNER.toTables(tx);
  const minted = changes.mint.map((role) => ({ ...role, id: request.ids.uuid() }));

  const recorded = JSON.stringify([
    ...changes.recorded,
    ...minted.map((actor) => ({ role: actor.role, id: actor.id })),
  ]);

  let installationID: string;
  let installationState: 'staged' | 'active';

  if (gate.kind === 'create') {
    await log.bindKeyRing(tx);

    installationID = request.ids.uuid();
    installationState = gate.state;

    await db
      .insertInto('kernel_installation')
      .values({
        singleton: 1,
        installation_id: installationID,
        state: gate.state,
        actors: recorded,
        created_at_ms: request.nowMs,
        activated_at_ms: gate.state === 'active' ? request.nowMs : null,
        summary: null,
      })
      .execute();
  } else {
    invariant(facts.row !== null, 'an installation that opens has a row');

    installationID = facts.row.installationID;
    installationState = facts.row.state;

    await db.updateTable('kernel_installation').set({ actors: recorded }).execute();
  }

  const actors = await writeActorChanges(tx, request, {
    stored,
    written: [...changes.insert, ...minted],
    relabel: changes.relabel,
  });

  return { kind: 'resolved', installationID, state: installationState, actors };
}

interface ActorWrites {
  readonly stored: readonly ImportedActor[];
  readonly written: readonly ImportedActor[];
  readonly relabel: readonly ActorRole[];
}

async function writeActorChanges(
  tx: WriteTransaction,
  request: InstallationRequest,
  writes: ActorWrites,
): Promise<ReadonlyMap<string, Actor>> {
  const db = KERNEL_OWNER.toTables(tx);

  for (const actor of writes.written) {
    await db
      .insertInto('kernel_actors')
      .values({
        role: actor.role,
        actor_id: actor.id,
        label: actor.label,
        created_at_ms: request.nowMs,
      })
      .execute();
  }

  for (const role of writes.relabel) {
    await db
      .updateTable('kernel_actors')
      .set({ label: role.label })
      .where('role', '=', role.role)
      .execute();
  }

  const ids = new Map([...writes.stored, ...writes.written].map((actor) => [actor.role, actor.id]));

  return new Map(
    request.declared.map((role) => {
      const id = ids.get(role.role);

      invariant(id !== undefined, 'every declared role keeps an actor');

      return [role.role, { id, label: role.label }];
    }),
  );
}
