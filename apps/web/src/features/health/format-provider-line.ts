import { match } from 'ts-pattern';
import type { ShownProvider } from './types.ts';

type ProviderStanding = Pick<ShownProvider, 'name' | 'state' | 'connect' | 'account'>;

// How a provider that you connected stands. null for one that you didn't.
export function formatProviderLine(provider: ProviderStanding): string | null {
  const account = provider.account === null ? '' : ` (${provider.account})`;

  const standing = match(provider)
    .with({ state: 'not-connected' }, () => null)
    .with({ state: 'connected', connect: 'code' }, () => 'signed in')
    .with({ state: 'connected' }, () => 'connected')
    .with({ state: 'ended' }, () => 'needs a new sign-in')
    .with({ state: 'key-refused' }, () => 'refused its key')
    .exhaustive();

  return standing === null ? null : `${provider.name}${account}: ${standing}`;
}
