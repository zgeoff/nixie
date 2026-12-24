import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { buildBrowserClick } from './browser/build-browser-click.ts';
import { buildBrowserDownload } from './browser/build-browser-download.ts';
import { buildBrowserFill } from './browser/build-browser-fill.ts';
import { buildBrowserNavigate } from './browser/build-browser-navigate.ts';
import { buildBrowserOpen } from './browser/build-browser-open.ts';
import { buildBrowserRead } from './browser/build-browser-read.ts';
import { buildBrowserReload } from './browser/build-browser-reload.ts';
import { buildBrowserScreenshot } from './browser/build-browser-screenshot.ts';
import { buildBrowserScroll } from './browser/build-browser-scroll.ts';
import { COMPUTER_MIGRATIONS } from './schema/computer-migrations.ts';
import { computerProjection } from './state/computer-projection.ts';
import type { ComputerOptions, ComputerTables } from './types.ts';

// The assistant's one lasting desktop. Each call builds its own kit, so every host installs a fresh
// feature.
export function createComputer(options: ComputerOptions) {
  const kit = defineFeature<ComputerTables>()({
    name: 'computer',
    subjects: {
      desktop: { shortIDPrefix: 'dsk', neverForgotten: true },
      view: { shortIDPrefix: 'vue' },
      clearing: { shortIDPrefix: 'clr', neverForgotten: true },
    },
    migrations: COMPUTER_MIGRATIONS,
    uses: {
      desktop: sandboxes.persistent({
        name: 'desktop',
        image: options.image,
        limits: options.limits,
        network: 'public',
        tunnels: 'browser',
        idleMs: 3 * 60_000,
        carryOver: null,
      }),
      files: files.use(),
    },
  });

  const plan = {
    files: kit.uses.files,
    solver: options.solver,
    scanText: options.scanText,
    wasTyped: options.wasTyped,
    desktop: {
      sandboxes: kit.uses.desktop,
      pageChecks: options.pageChecks,
      timeZone: options.timeZone,
      locale: options.locale ?? null,
      run: { id: null },
    },
  };

  const feature = kit.feature({
    about: 'use a browser, a screen and a shell on a computer of your own.',
    operations: {
      'computer.browser-open': kit.operation(buildBrowserOpen(plan)),
      'computer.browser-navigate': kit.operation(buildBrowserNavigate(plan)),
      'computer.browser-reload': kit.operation(buildBrowserReload(plan)),
      'computer.browser-read': kit.operation(buildBrowserRead(plan)),
      'computer.browser-screenshot': kit.operation(buildBrowserScreenshot(plan)),
      'computer.browser-scroll': kit.operation(buildBrowserScroll(plan)),
      'computer.browser-click': kit.operation(buildBrowserClick(plan)),
      'computer.browser-fill': kit.operation(buildBrowserFill(plan)),
      'computer.browser-download': kit.operation(buildBrowserDownload(plan)),
    },
    projections: [kit.projection(computerProjection)],
  });

  return { feature };
}
