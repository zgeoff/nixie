import { rm } from 'node:fs/promises';
import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { $ } from 'bun';
import invariant from 'tiny-invariant';

export interface RemovalPlan {
  // the harness's folder, which holds the store
  readonly folder: string;
  readonly dataPath: string;

  // nixie's own environment, so the removal reaches the Docker daemon that nixie used
  readonly env: Readonly<Record<string, string>>;
}

// Starts a program that removes each container of the nixie, then the folder, once the returned function
// is called or the harness dies. `down` kills the harness's process group after 5 seconds, so the program
// has a group of its own.
export function startContainerRemoval(plan: RemovalPlan): () => Promise<void> {
  const removal = Bun.spawn([process.execPath, import.meta.path, plan.folder, plan.dataPath], {
    detached: true,
    cwd: plan.folder,
    env: plan.env,
    stdin: 'pipe',
    stdout: 'ignore',

    // `down` fails while anything holds the harness's output open, so it never reports a stop as done
    // before the containers are gone
    stderr: 'inherit',
  });

  return async () => {
    await removal.stdin.end();

    const exitCode = await removal.exited;

    invariant(exitCode === 0, `the containers of the nixie in ${plan.folder} may still be there`);
  };
}

// how long to go on trying while Docker refuses or can't be reached
const giveUpAfterMs = 60_000;
const retryEveryMs = 1000;

// nixie notes a sandbox before its container is made and until it is gone, so the notes name every
// container of this nixie and no other's. The folder goes last, so a removal that fails leaves them.
async function runRemoval(folder: string, dataPath: string): Promise<boolean> {
  const ids = readTableRows(dataPath, 'sandboxes_sandboxes').map((row) =>
    String(row['sandbox_id']),
  );

  // no sandbox starts here, so nothing runs the relay
  const docker = startDockerRuntime({ dockerPath: 'docker', relayScript: '' });
  const deadlineMs = Date.now() + giveUpAfterMs;
  let hasTold = false;

  for (;;) {
    const removed = await Promise.allSettled(ids.map((id) => docker.destroy(id)));

    const failed = removed.find((result) => result.status === 'rejected');

    if (failed === undefined) {
      // This folder is also the cleanup process's working directory. Keep it until Docker exits.
      const image = process.env['NIXIE_TEST_COMPUTER_IMAGE'];

      if (image !== undefined && /^nixie-verify-computer:[\da-f-]{36}$/u.test(image)) {
        await $`docker image rm ${image}`.quiet();
      }

      await rm(folder, { recursive: true, force: true });

      return true;
    }

    if (!hasTold) {
      hasTold = true;

      // The reader of the harness's output may have gone, and the removal goes on without it.
      await toSettledResult(
        Bun.write(
          Bun.stderr,
          `nixie's containers are not removed yet, and its store stays in ${folder} until they are: ${String(failed.reason)}\n`,
        ),
      );
    }

    if (Date.now() >= deadlineMs) {
      return false;
    }

    await Bun.sleep(retryEveryMs);
  }
}

if (import.meta.main) {
  const [folder, dataPath] = process.argv.slice(2);

  invariant(folder !== undefined && dataPath !== undefined, 'give the folder and the store');

  // ends when the harness closes its side, or dies
  await Bun.stdin.text();

  // a Docker that never answers holds an attempt open past its own deadline
  const isRemoved = await Promise.race([
    runRemoval(folder, dataPath),
    Bun.sleep(giveUpAfterMs + retryEveryMs).then(() => false),
  ]);

  const exitCode = isRemoved ? 0 : 1;

  process.exit(exitCode);
}
