import { match } from 'ts-pattern';
import type { ShownConnection, ShownProvider } from './types.ts';

type ProviderStanding = Pick<ShownConnection, 'state' | 'account' | 'fingerprint' | 'lastDay'> &
  Pick<ShownProvider, 'connect'>;

// How the provider stands, in one line under its name.
export function formatProviderState(provider: ProviderStanding): string {
  const state = match(provider)
    .with({ state: 'connected', connect: 'none' }, () => 'Set up in the settings of this nixie')
    .with({ state: 'connected' }, () => 'Connected')
    .with({ state: 'not-connected' }, () => 'Not connected')
    .with({ state: 'ended' }, () => 'The sign-in ended')
    .with({ state: 'key-refused' }, () => 'The provider refused the key')
    .exhaustive();

  return [
    state,
    provider.account,
    provider.fingerprint === null ? null : `key ${provider.fingerprint}`,
    provider.lastDay === null ? null : `works until ${provider.lastDay}`,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}
