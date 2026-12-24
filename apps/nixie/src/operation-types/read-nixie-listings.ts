import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WireListing } from '@heynixie/contract';
import { toWireListing } from '@heynixie/http-surface';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';

// The operations your capability reaches, read from a fresh install in a temporary folder, so the
// generated types follow the distribution's features as they are wired.
export async function readNixieListings(): Promise<readonly WireListing[]> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-listings-'));

  try {
    const rootKeyPath = join(folder, 'root.key');

    writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

    const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath, homeZone: 'UTC' };

    const deps = {
      clock: systemClock,
      ids: systemIDs,
      log: (event: string) => {
        invariant(event !== 'store.commit_hook_failed', 'a commit hook failed');
      },
    };

    const installed = await installNixieHost(config, deps);

    invariant(installed.kind === 'installed', () => `no install: ${JSON.stringify(installed)}`);

    const started = await startNixieHost(config, deps);

    invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

    const nixie = started.nixie;

    // Each operation, one that a tool list would hide included, because a page may ask for it.
    const listings = nixie.you.reach.flatMap((name) => {
      const listing = nixie.you.findListing(name);

      return listing === null ? [] : [toWireListing(listing)];
    });

    await started.nixie.stop({ graceMs: 0 });

    return listings;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
