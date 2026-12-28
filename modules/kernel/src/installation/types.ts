import type { ActorRole } from '../host/types.ts';

// unkeyed: an installation whose log lost the record of its key ring.
export type InstallationState = 'empty' | 'partial' | 'staged' | 'active' | 'unkeyed';

// What a call asks of the installation. start opens an active one. stage creates one on an empty
// store that only an import writes to, and conversion opens it to import, until activation.
export type InstallationStep = 'start' | 'stage' | 'conversion';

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

export interface ActorChanges {
  readonly kind: 'changes';

  // Roles never stored before, which get a new random ID.
  readonly mint: readonly ActorRole[];
  readonly relabel: readonly ActorRole[];

  // Every actor the installation has stored, once these changes are written, minted ones aside.
  readonly recorded: readonly RecordedActor[];
}
