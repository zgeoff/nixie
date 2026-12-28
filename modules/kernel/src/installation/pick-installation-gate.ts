import { match } from 'ts-pattern';
import type { InstallationRefusal, InstallationState, InstallationStep } from './types.ts';

export type InstallationGate =
  | { readonly kind: 'create' }
  | { readonly kind: 'open' }
  | InstallationRefusal;

export const PARTIAL_DETAIL =
  'the store holds data but no installation. Keep the file and check its contents before installing at a new path';

export const UNKEYED_DETAIL =
  "the store's record of its key ring is gone, so nothing could be written to its log; restore the store from a backup";

export const STAGED_DETAIL =
  'installation stopped before activation. Keep the staged file and retry the install at a new path';

// Which steps each installation state allows: stage needs an empty store, start an active one, and
// setup a staged one.
export function pickInstallationGate(
  step: InstallationStep,
  state: InstallationState,
  installationID: string | null,
): InstallationGate {
  if (state === 'partial') {
    return { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL };
  }

  if (state === 'unkeyed') {
    return { kind: 'refused', reason: 'key', detail: UNKEYED_DETAIL };
  }

  const exists = `installation ${installationID ?? 'unknown'} exists`;

  return match(step)
    .with('stage', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({ kind: 'create' }))
        .with('staged', () => ({ kind: 'refused', reason: 'staged', detail: STAGED_DETAIL }))
        .with('active', () => ({ kind: 'refused', reason: 'already-installed', detail: exists }))
        .exhaustive(),
    )
    .with('start', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({
          kind: 'refused',
          reason: 'not-installed',
          detail: 'the store holds no installation; install it first',
        }))
        .with('staged', () => ({ kind: 'refused', reason: 'staged', detail: STAGED_DETAIL }))
        .with('active', () => ({ kind: 'open' }))
        .exhaustive(),
    )
    .with('setup', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({
          kind: 'refused',
          reason: 'not-staged',
          detail: 'the store has no staged installation',
        }))
        .with('staged', () => ({ kind: 'open' }))
        .with('active', () => ({
          kind: 'refused',
          reason: 'not-staged',
          detail: 'the installation is active. Start it instead',
        }))
        .exhaustive(),
    )
    .exhaustive();
}
