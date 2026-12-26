import { secrets } from '@heynixie/secrets';
import type { Provider } from '../types.ts';

// One use of the secrets service for each provider that takes a credential, by the provider's ID,
// so no two providers share one.
export function buildCredentials<Profile>(providers: readonly Provider<Profile>[]) {
  return Object.fromEntries(
    providers.flatMap((provider) =>
      provider.connect.kind === 'none'
        ? []
        : [[provider.id, secrets.use(toSecretOptions(provider.id, provider.connect))]],
    ),
  );
}

function toSecretOptions(
  type: string,
  connect: Exclude<Provider<unknown>['connect'], { kind: 'none' }>,
) {
  return {
    type,
    sites: connect.sites,
    ...(connect.kind === 'code' ? { signIn: connect.renewal } : {}),
  };
}
