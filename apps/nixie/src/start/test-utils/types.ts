import type { AgentSurface } from '@heynixie/agent';
import type { Network } from '@heynixie/network';
import type { NixieExecute } from '../../loop/list-nixie-surfaces.ts';
import type { Nixie } from '../assemble-nixie.ts';
import type { NixieFeatures } from '../build-nixie-features.ts';
import type { NixieStartConfig, NixieStartDeps } from '../start-nixie-host.ts';
import type { NixieParts, UntypedFeature } from '../types.ts';

interface AddedToNixie {
  readonly features: readonly UntypedFeature[];

  // Who may ask for each added operation, such as you or the conversation.
  readonly rows: Readonly<Record<string, readonly string[]>>;
}

// The surfaces in place of the standard distribution's own.
export interface PickedSurfaces {
  readonly listSurfaces: (execute: NixieExecute) => readonly AgentSurface[];

  // Takes scripts out, as whoever wants no execute does.
  readonly hasScripts: boolean;
  readonly hasRecordings?: boolean;

  // A row that the capabilities table lacks, though its operation is installed.
  readonly missingRow?: string;
}

export type AddToNixie = (
  vault: NixieFeatures['vault'],
  spending: NixieFeatures['spending'],
  built: Pick<NixieFeatures, 'features' | 'services'>,
) => AddedToNixie;

export interface TestNixiePlan {
  readonly config: NixieStartConfig;
  readonly deps: NixieStartDeps;

  // What the test adds, built on the plan's own vault, spending, features and services.
  readonly add?: AddToNixie;

  readonly surfaces?: PickedSurfaces;

  // The way out in place of the real network.
  readonly network?: Network;

  // A fake guest needs no ports held until the test process exits.
  readonly guestProxies?: NixieParts['guestProxies'];

  // Hears the nixie that starts, for a test that reads its installed features.
  readonly onBuilt?: (nixie: Nixie) => void;
}
