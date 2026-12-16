import type { Clock, Policy } from '@heynixie/core';
import type { NixieCodeRunner, NixieModel, NixieOperations } from './build-nixie-features.ts';
import type { NixieRule } from './rules/types.ts';

export interface NixieConfig {
  readonly dataPath: string;

  // A file outside the database holding the 32-byte root key.
  readonly rootKeyPath: string;

  // The folder holding memory's pinned encoder model. Unset, memory searches keywords only.
  readonly encoderDir?: string;

  // The owner's rules, which decide each tool call of the assistant. With none, every such call
  // waits for the owner, as in v1.
  readonly rules?: readonly NixieRule[];

  // Serves the API and the web client on loopback. Unset, the host runs headless.
  readonly serve?: NixieServeConfig;

  // The owner's definitions folder, read once at start when a model runs: persona.md, and nixie.yaml
  // naming prompt overrides. Unset, the prompt has no persona and no overrides.
  readonly definitionsDir?: string;

  // The owner's name as the model's prompt gives it. Unset, the instructions' default.
  readonly ownerName?: string;

  // The IANA zone a task schedule set in the owner's zone reads in, such as Australia/Sydney. Unset,
  // UTC.
  readonly ownerZone?: string;

  // How long the conversation idles after a turn before the clock wakes the model, as v1's
  // conversation.wake_after. Unset, the clock stays off.
  readonly wakeAfterMs?: number;
}

// Serving the API signs browsers in with device sessions: a code from nixie enrol-code enrols one.
export interface NixieServeConfig {
  // The folder of the web client's build. Unset, nixie serves the API alone.
  readonly webDir?: string;

  // 0 picks a free port.
  readonly port: number;
}

export interface NixieInstallDeps {
  readonly clock?: Clock;
}

export interface NixieDeps extends NixieInstallDeps {
  // Replaces the standard policy, which the config's rules decide.
  readonly policy?: Policy<NixieOperations>;

  // The model the loop runs. Unset, the host runs no model thread.
  readonly model?: NixieModel;

  // Where the model's code runs: sandboxes that hold the code image under the name given. Unset,
  // the model has no code tools.
  readonly code?: Omit<NixieCodeRunner, 'clock'>;

  // Runs with the installation's ID once the store is open and its writer lock held, before any
  // feature starts, so a second start of a held store never reaches it. A rejection fails the start.
  readonly claimSandboxes?: (installationID: string) => Promise<unknown>;
}
