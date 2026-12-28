import { readInstallation } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';

export async function readJourneyStoreOrigin(dataPath: string): Promise<boolean> {
  const opened = await openSqliteStore(dataPath, { log: throwHookFailure });

  invariant(opened.kind === 'opened', `the journey store did not open: ${opened.kind}`);

  try {
    const installation = await readInstallation(opened.store);

    invariant(installation !== null, 'the journey store holds no installation');

    return installation.state === 'active' && installation.summary !== null;
  } finally {
    await opened.store.close();
  }
}
