import { readInstallation } from '@heynixie/kernel/test-utils';
import type { ImportSummary } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';

export type JourneyStoreOrigin =
  | { readonly kind: 'fresh' }
  | { readonly kind: 'staged' }
  | { readonly kind: 'imported'; readonly summary: ImportSummary };

// Whether the store at dataPath came from a fresh install, an import that never activated, or an
// activated import. An imported journey checks this before it starts, so a store that fell back to
// a fresh install fails the journey.
export async function readJourneyStoreOrigin(dataPath: string): Promise<JourneyStoreOrigin> {
  const opened = await openSqliteStore(dataPath, { onCommitHookError: throwCommitHookError });

  invariant(opened.kind === 'opened', `the journey store did not open: ${opened.kind}`);

  let installation: Awaited<ReturnType<typeof readInstallation>>;

  try {
    installation = await readInstallation(opened.store);
  } finally {
    await opened.store.close();
  }

  invariant(installation !== null, 'the journey store holds no installation');

  if (installation.state === 'staged') {
    return { kind: 'staged' };
  }

  return installation.summary === null
    ? { kind: 'fresh' }
    : { kind: 'imported', summary: installation.summary };
}

function throwCommitHookError(error: unknown): never {
  throw error;
}
