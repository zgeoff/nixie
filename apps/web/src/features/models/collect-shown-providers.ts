import type { ShownProvider } from './types.ts';

// Show broken connections first, then the providers in use.
export function collectShownProviders(
  providers: readonly ShownProvider[],
): readonly ShownProvider[] {
  return [
    ...providers.filter((provider) => isBroken(provider)),
    ...providers.filter((provider) => provider.state === 'connected'),
    ...providers.filter((provider) => provider.state === 'not-connected'),
  ];
}

function isBroken(provider: ShownProvider): boolean {
  return provider.state === 'ended' || provider.state === 'key-refused';
}
