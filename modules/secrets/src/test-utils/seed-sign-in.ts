import { defineFeature } from '@heynixie/kernel';
import type { TestHost } from '@heynixie/kernel/test-utils';
import type { KeptSignIn } from '../service/attach-use.ts';
import { readOwnSites, writeOwnSites } from '../service/own-sites.ts';
import type { ServiceTables } from '../service/sites-projection.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';

// Keeps a sign-in of one secret's own, beside the sites it has. Only a return from the browser keeps
// one in nixie, and it never keeps a client secret with it.
export async function seedSignIn(
  host: Pick<TestHost<Record<string, never>>, 'write'>,
  ref: string,
  signIn: KeptSignIn,
): Promise<void> {
  const owner = defineFeature<ServiceTables>()({
    name: 'secrets',
    subjects: { secret: { shortIDPrefix: 'sec', forget: 'plain' } },
    migrations: [],
  });

  await host.write(owner.feature({ operations: {} }), async (tx) => {
    const kept = await readOwnSites(tx, parseSecretRef(ref));

    const sites = kept.kind === 'own' ? kept.sites : undefined;

    await writeOwnSites(
      tx,
      parseSecretRef(ref),
      { ...(sites === undefined ? {} : { sites }), signIn },
      kept,
    );
  });
}
