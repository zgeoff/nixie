import type { ActorRole } from '../host/types.ts';

// unkeyed: an installation whose log lost the record of its key ring.
export type InstallationState = 'empty' | 'partial' | 'staged' | 'active' | 'unkeyed';

// Stage creates the installation. Setup runs on the staged store. Start requires activation.
export type InstallationStep = 'start' | 'stage' | 'setup';

// An actor as the installation row records it when first stored, so a lost row can only come back
// with the same ID.
export interface RecordedActor {
  readonly role: string;
  readonly id: string;
}

interface InstallationRow {
  readonly installationID: string;
  readonly state: 'staged' | 'active';
  readonly actors: readonly RecordedActor[];
}

export interface InstallationFacts {
  readonly row: InstallationRow | null;
  readonly actorCount: number;
  readonly hasEvents: boolean;
  readonly keyBound: boolean;
}

type InstallationRefusalReason =
  | 'installation'
  | 'key'
  | 'not-installed'
  | 'partial'
  | 'already-installed'
  | 'staged'
  | 'not-staged'
  | 'actors';

export interface InstallationRefusal {
  readonly kind: 'refused';
  readonly reason: InstallationRefusalReason;
  readonly detail: string;
}

export interface StoredActor extends RecordedActor {
  readonly label: string;
}

export interface ActorFacts {
  readonly declared: readonly ActorRole[];
  readonly stored: readonly StoredActor[];

  // Every actor the installation has stored, even one whose row is gone.
  readonly recorded: readonly RecordedActor[];
}

export interface ActorChanges {
  readonly kind: 'changes';

  // Roles never stored before, which get a new random ID.
  readonly mint: readonly ActorRole[];
  readonly relabel: readonly ActorRole[];

  // Every actor the installation has stored, once these changes are written, minted ones aside.
  readonly recorded: readonly RecordedActor[];
}
