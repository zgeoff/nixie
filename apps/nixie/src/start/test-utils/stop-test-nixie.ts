import type { NixieHost } from '../open-nixie-host.ts';

export async function stopTestNixie(
  nixie: NixieHost,
  stop: () => Promise<unknown> = () => nixie.stop({ graceMs: 0 }),
): Promise<void> {
  try {
    await stop();
  } finally {
    // The first stop can return while a transaction holds the store. The second waits for it
    // to close, even when a journey's listener failed to stop.
    await nixie.host.stop({ graceMs: 0 });
  }
}
