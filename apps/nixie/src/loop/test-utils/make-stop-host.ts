import type { NixieHost } from '../../start/open-nixie-host.ts';

export interface HeldHost {
  nixie: { readonly stop: (...args: Parameters<NixieHost['stop']>) => Promise<unknown> } | null;
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup lets go of the host that it stops, and is made out here, where it can reach nothing else.
export function makeStopHost(held: HeldHost): () => Promise<void> {
  return async () => {
    const nixie = held.nixie;

    held.nixie = null;

    await nixie?.stop({ graceMs: 0 });
  };
}
