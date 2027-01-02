import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createShopComputerImage } from './create-shop-computer-image.ts';
import { pickStartSwitches } from './pick-start-switches.ts';
import { runControlProgram } from './run-control-program.ts';
import { startContainerRemoval } from './start-container-removal.ts';
import { startPrivateToolServer } from './start-private-tool-server.ts';
import { startShop } from './start-shop.ts';
import { startWidgetSource } from './start-widget-source.ts';
import { writeLocalNixie } from './write-local-nixie.ts';

// The app of the verify CLI's `local` target. It prints one ready line with its endpoints, and stops
// everything on SIGTERM.
export async function runVerifyHarness(): Promise<void> {
  const stopped = new AbortController();

  process.once('SIGTERM', () => {
    stopped.abort();
  });

  // Keep the image under this process until the detached cleanup takes over.
  const base = process.env['NIXIE_VERIFY_COMPUTER'] ?? '';

  await using computer = base === '' ? null : await createShopComputerImage(base);

  const folder = await mkdtemp(join(tmpdir(), 'nixie-verify-'));

  // It comes last, so a slow Docker holds up nothing else that the stop does.
  const cleanup = { run: () => rm(folder, { recursive: true, force: true }) };

  await using stack = new AsyncDisposableStack();

  stack.defer(() => cleanup.run());

  const switches = pickStartSwitches(process.env);
  const shop = computer === null ? null : await startShop(folder);

  if (shop !== null) {
    stack.defer(shop.stop);
  }

  const local = await writeLocalNixie({
    folder,
    ...switches,
    computer: shop === null || computer === null ? null : { image: computer.name, site: shop },
  });

  const hasContainers = switches.hasCode || switches.hasDrawing || shop !== null;

  // A stop in the middle of a code run or a drawing can end nixie, and this harness, before the
  // container goes.
  if (hasContainers) {
    cleanup.run = startContainerRemoval({
      folder,
      dataPath: local.env.NIXIE_DATA_PATH,
      env: local.env,
    });

    computer?.handOffRemoval();
  }

  const widget = startWidgetSource();

  stack.defer(widget.stop);

  const privateTool = switches.hasCode ? await startPrivateToolServer() : null;

  stack.defer(() => privateTool?.stop());

  await runControlProgram({
    cliPath: local.cliPath,
    env: { ...local.env, NIXIE_LOCAL_ORIGINS: widget.origin },
    fixtureURLs: {
      widgetURL: widget.url,
      ...(privateTool === null ? {} : { privateURL: privateTool.url }),
    },
    nixiePort: 0,
    controlPort: 0,
    toolServerPort: 0,
    realModel: null,
    realModelPersona: null,
    commit: 'worktree',

    // the store names the containers that the stop removes
    resetRefusal: hasContainers
      ? 'a nixie with containers keeps its store: run `up --restart` for a fresh one'
      : null,
    pickRoutes: () => ({}),
    onServing: (serving) => {
      const ready = {
        event: 'ready',

        // the session cookie is Secure, which Chrome keeps on plain HTTP only for localhost
        web: serving.web,
        control: serving.control,
        cli: local.cliPath,
        db: serving.dataPath,
        googlePage: serving.googlePage,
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
