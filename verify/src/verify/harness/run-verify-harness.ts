import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickStartSwitches } from './pick-start-switches.ts';
import { runControlProgram } from './run-control-program.ts';
import { startContainerRemoval } from './start-container-removal.ts';
import { writeLocalNixie } from './write-local-nixie.ts';

// The app of the verify CLI's `local` target. It prints one ready line with its endpoints, and stops
// everything on SIGTERM.
export async function runVerifyHarness(): Promise<void> {
  const stopped = new AbortController();

  process.once('SIGTERM', () => {
    stopped.abort();
  });

  const folder = await mkdtemp(join(tmpdir(), 'nixie-verify-'));

  // It comes last, so a slow Docker holds up nothing else that the stop does.
  const cleanup = { run: () => rm(folder, { recursive: true, force: true }) };

  await using stack = new AsyncDisposableStack();

  stack.defer(() => cleanup.run());

  const switches = pickStartSwitches(process.env);
  const hasContainers = switches.hasCode || switches.hasDrawing;

  const local = await writeLocalNixie({ folder, ...switches });

  // A stop in the middle of a code run or a drawing can end nixie, and this harness, before the
  // container goes.
  if (hasContainers) {
    cleanup.run = startContainerRemoval({
      folder,
      dataPath: local.env.NIXIE_DATA_PATH,
      env: local.env,
    });
  }

  await runControlProgram({
    cliPath: local.cliPath,
    env: local.env,
    nixiePort: 0,
    controlPort: 0,
    realModelURL: null,
    commit: 'worktree',

    // the store names the containers that the stop removes
    resetRefusal: hasContainers
      ? 'a nixie that uses Docker keeps its store: run `up --restart` for a fresh one'
      : null,
    backupJob: local.backupJob,
    pickRoutes: () => ({}),
    onServing: (serving) => {
      const ready = {
        event: 'ready',

        // the session cookie is Secure, which Chrome keeps on plain HTTP only for localhost
        web: serving.web,
        control: serving.control,
        cli: local.cliPath,
        db: serving.dataPath,
      };

      process.stdout.write(`${JSON.stringify(ready)}\n`);
    },
    stopped,
  });
}

if (import.meta.main) {
  await runVerifyHarness();

  process.exit(0);
}
