import type { ShownProvider } from './types.ts';

// The providers in the page's order: first each that needs the user, then the rest as nixie lists
// them.
export function collectShownProviders(
  providers: readonly ShownProvider[],
): readonly ShownProvider[] {
  return [
    ...providers.filter((provider) => isBroken(provider)),
    ...providers.filter((provider) => !isBroken(provider)),
  ];
}

function isBroken(provider: ShownProvider): boolean {
  return (
    provider.state === 'ended' ||
    provider.state === 'key-refused' ||
    provider.warning !== null ||
    provider.cap !== null
  );
}
