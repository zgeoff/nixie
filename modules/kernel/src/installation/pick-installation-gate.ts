import { match } from 'ts-pattern';
import type { InstallationRefusal, InstallationState, InstallationStep } from './types.ts';

export type InstallationGate =
  | { readonly kind: 'create'; readonly state: 'staged' | 'active' }
  | { readonly kind: 'open' }
  | InstallationRefusal;

export const PARTIAL_DETAIL =
  'the store holds data but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again';

export const UNKEYED_DETAIL =
  "the store's record of its key ring is gone, so nothing could be written to its log; restore the store from a backup";

export const STAGED_DETAIL =
  'an install or import staged this store and never finished; move the file aside, then run the install or import again';

// Which steps each installation state allows: install and stage need an empty store, start an
// active one, and conversion a staged one.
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
    .with('install', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({ kind: 'create', state: 'active' }))
        .with('staged', () => ({ kind: 'refused', reason: 'staged', detail: STAGED_DETAIL }))
        .with('active', () => ({ kind: 'refused', reason: 'already-installed', detail: exists }))
        .exhaustive(),
    )
    .with('stage', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({ kind: 'create', state: 'staged' }))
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
    .with('conversion', () =>
      match(state)
        .returnType<InstallationGate>()
        .with('empty', () => ({
          kind: 'refused',
          reason: 'not-staged',
          detail: 'no import staged this store',
        }))
        .with('staged', () => ({ kind: 'open' }))
        .with('active', () => ({
          kind: 'refused',
          reason: 'not-staged',
          detail: 'the import is activated; start the installation instead',
        }))
        .exhaustive(),
    )
    .exhaustive();
}
