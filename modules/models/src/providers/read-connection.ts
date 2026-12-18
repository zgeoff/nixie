import type { WiredRead } from '@heynixie/kernel';
import { secret } from '@heynixie/secrets';
import type { SecretHandle } from '@heynixie/secrets';
import type { Provider } from '../types.ts';

// One use of the secrets service for each provider that has a credential, by the provider's ID. A
// provider is connected while that use keeps a secret, so nothing else has to remember it.
export function buildKeyrings<Profile>(providers: readonly Provider<Profile>[]) {
  return Object.fromEntries(
    providers.flatMap((provider) => {
      const connect = provider.connect;

      if (connect.kind === 'none') {
        return [];
      }

      return [
        [
          provider.id,
          secret({
            type: provider.id,
            sites: connect.sites,
            ...(connect.kind === 'code' ? { signIn: connect.renewal } : {}),
          }),
        ] as const,
      ];
    }),
  );
}

export type Keyrings = Readonly<Record<string, SecretHandle>>;

export interface Connection {
  // ended: the provider takes it no more, until the user connects it again.
  readonly state: 'connected' | 'not-connected' | 'ended';
  readonly ref: string | null;
  readonly account: string | null;
}

interface ReadableTx {
  readonly wired: WiredRead;
}

// A provider with nothing to sign in to is always connected.
export async function readConnection(
  tx: ReadableTx,
  keyring: SecretHandle | undefined,
): Promise<Connection> {
  if (keyring === undefined) {
    return { state: 'connected', ref: null, account: null };
  }

  const list = await keyring.list(tx);

  const kept = list.kept.at(-1);

  return kept === undefined
    ? { state: 'not-connected', ref: null, account: null }
    : { state: kept.isEnded ? 'ended' : 'connected', ref: kept.ref, account: kept.label };
}
