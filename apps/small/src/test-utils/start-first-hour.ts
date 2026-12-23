import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { installSmall } from '../install-small.ts';
import { startSmall } from '../start-small.ts';

// The small distribution installed on an empty folder and started, with what each caller of its table
// may ask for. Disposing of it stops the host and removes the folder.
export async function startFirstHour(startMs: number) {
  const stack = new AsyncDisposableStack();

  const folder = mkdtempSync(join(tmpdir(), 'small-first-hour-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  try {
    const rootKeyPath = join(folder, 'root.key');

    writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

    const parts = {
      files: { dataPath: join(folder, 'small.db'), rootKeyPath },
      clock: manualClock(startMs),
      ids: createTestIDs(),
      log: throwHookFailure,
    };

    const installed = await installSmall(parts);

    invariant(installed.kind === 'installed', `the install ended ${JSON.stringify(installed)}`);

    const small = await startSmall(parts);

    invariant(small.kind === 'started', `the start ended ${JSON.stringify(small)}`);

    const host = small.host;

    stack.defer(async () => {
      await host.stop({ graceMs: 0 });
    });

    return {
      hostCommands: host.capability(small.actors.host, small.capabilities.for('host')),
      signIn: host.capability(small.actors['sign-in'], small.capabilities.for('sign-in')),
      you: host.capability(small.actors.owner, small.capabilities.for('you')),
      readTokenSession: (token: string) =>
        host.readPorts((wired) => small.signedIn.readTokenSession(wired, token)),
      dispose: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
