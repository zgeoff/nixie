import { files } from '@heynixie/files';
import type { LiveConnection } from '@heynixie/http-surface';
import { defineFeature } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import type { Threads } from '@heynixie/threads';
import { buildBrowserClick } from './browser/build-browser-click.ts';
import { buildBrowserClose } from './browser/build-browser-close.ts';
import { buildBrowserDownload } from './browser/build-browser-download.ts';
import { buildBrowserFill } from './browser/build-browser-fill.ts';
import { buildBrowserNavigate } from './browser/build-browser-navigate.ts';
import { buildBrowserOpen } from './browser/build-browser-open.ts';
import { buildBrowserRead } from './browser/build-browser-read.ts';
import { buildBrowserReload } from './browser/build-browser-reload.ts';
import { buildBrowserScreenshot } from './browser/build-browser-screenshot.ts';
import { buildBrowserScroll } from './browser/build-browser-scroll.ts';
import { buildBrowserUpload } from './browser/build-browser-upload.ts';
import { CLEARING_SUBJECT_TYPE, COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from './constants.ts';
import { buildCancelHandOver } from './control/build-cancel-hand-over.ts';
import { buildHandBack, buildTakeBack } from './control/build-hand-back.ts';
import { buildHandOver } from './control/build-hand-over.ts';
import { buildReadComputer } from './control/build-read-computer.ts';
import { buildTakeOver } from './control/build-take-over.ts';
import { buildWatch, watchOutput } from './control/build-watch.ts';
import { COMPUTER_MESSAGE_TYPES } from './control/computer-message-types.ts';
import { createLiveDesk } from './control/create-live-desk.ts';
import { createPagePorts } from './ports/create-page-ports.ts';
import { readBrowserView } from './ports/read-browser-view.ts';
import { readWaitingAsks } from './ports/read-waiting-asks.ts';
import { COMPUTER_EVENT_MIGRATIONS } from './schema/computer-event-migrations.ts';
import { COMPUTER_MIGRATIONS } from './schema/computer-migrations.ts';
import { buildScreenClick } from './screen/build-screen-click.ts';
import { buildScreenScroll } from './screen/build-screen-scroll.ts';
import { buildScreenType } from './screen/build-screen-type.ts';
import { buildScreenshot } from './screen/build-screenshot.ts';
import { copyDesktop } from './session/copy-desktop.ts';
import type { DesktopPlan } from './session/open-desktop.ts';
import { buildExportFile } from './shell/build-export-file.ts';
import { buildReadFile } from './shell/build-read-file.ts';
import { buildRun } from './shell/build-run.ts';
import { buildWriteFile } from './shell/build-write-file.ts';
import { computerProjection } from './state/computer-projection.ts';
import type { ComputerOptions, ComputerTables } from './types.ts';
import { openLiveWatch } from './watch/open-live-watch.ts';
import { buildClearSites } from './workers/build-clear-sites.ts';
import { createStayAwake } from './workers/create-stay-awake.ts';
import { createTellWatching } from './workers/create-tell-watching.ts';

// A page may be a whole screen behind before nixie gives up on it.
const MAX_WAITING_BYTES = 8 * 1024 * 1024;

// The assistant's one lasting desktop. Each call builds its own kit, so every host installs a fresh
// feature.
export function createComputer(options: ComputerOptions) {
  const guest = {
    pageChecks: options.pageChecks,
    timeZone: options.timeZone,
    locale: options.locale ?? null,
    sleep: (delayMs: number, signal: AbortSignal) => options.clock.sleep(delayMs, signal),
  };

  const sandbox =
    options.image === null
      ? null
      : sandboxes.persistent({
          name: 'desktop',
          image: options.image,
          limits: options.limits,
          network: 'public',
          pageAccount: 'browser',
          idleMs: 3 * 60_000,
          carryOver: (from, to) => copyDesktop(guest, from, to),
        });

  const kit = defineFeature<ComputerTables>()({
    name: 'computer',
    subjects: {
      desktop: { shortIDPrefix: 'dsk', forget: 'never' },
      view: { shortIDPrefix: 'vue', forget: 'plain' },
      clearing: { shortIDPrefix: 'clr', forget: 'never' },
    },
    migrations: COMPUTER_MIGRATIONS,
    uses: {
      ...(sandbox === null ? {} : { desktop: sandbox }),
      files: files.use(),
      messages: threads.messages.use(COMPUTER_MESSAGE_TYPES),
    },
    eventMigrations: COMPUTER_EVENT_MIGRATIONS,
  });

  const live = createLiveDesk();

  const desktop: DesktopPlan = {
    sandboxes: kit.uses.desktop ?? null,
    ...guest,
    run: { id: null, lastTab: 0, hasNewDisk: false },
    acts: {
      open: 0,
      takeOver: new AbortController(),
      lastEndedAtMs: -Infinity,
      pendingPageActionID: null,
    },
    now: () => options.clock.now(),
  };

  const plan = {
    files: kit.uses.files,
    solver: options.solver,
    scanText: options.scanText,
    readLinkAddress: options.readLinkAddress,
    ownerName: options.ownerName,
    isWatched: () => live.watches.size > 0,
    desktop,
  };

  // A call that ended takes no message, so its news goes on, and the thread that takes it is the one
  // whose agent reads of the sites.
  const deliverNews: Threads<typeof COMPUTER_MESSAGE_TYPES>['deliver'] = async (
    wired,
    threadID,
    type,
    delivery,
  ) => {
    const inboxID = await options.readNewsInbox(wired, threadID);

    return kit.uses.messages.deliver(wired, inboxID, type, delivery);
  };

  const readIsDeniedToHearer: ComputerOptions['isSiteDenied'] = async (wired, site) => {
    const threadID = await options.readNewsInbox(wired, site.threadID);

    return options.isSiteDenied(wired, { ...site, threadID });
  };

  const control = {
    live,
    desktop,
    deliver: deliverNews,
    readActionThread: options.readActionThread,
    ownerName: options.ownerName,
    isSiteDenied: readIsDeniedToHearer,
    lapsesAfterMs: options.handOverLapsesAfterMs,
    handBackAfterMs: options.handBackAfterMs,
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
      'computer.browser-upload': kit.operation(buildBrowserUpload(plan)),
      'computer.browser-close': kit.operation(buildBrowserClose(plan)),
      'computer.screenshot': kit.operation(buildScreenshot(plan)),
      'computer.screen-click': kit.operation(buildScreenClick(plan)),
      'computer.screen-type': kit.operation(buildScreenType(plan)),
      'computer.screen-scroll': kit.operation(buildScreenScroll(plan)),
      'computer.run': kit.operation(buildRun(plan)),
      'computer.read-file': kit.operation(buildReadFile(plan)),
      'computer.write-file': kit.operation(buildWriteFile(plan)),
      'computer.export-file': kit.operation(buildExportFile(plan)),
      'computer.hand-over': kit.operation(buildHandOver(control)),
      'computer.cancel-hand-over': kit.operation(buildCancelHandOver()),
      'computer.take-back': kit.operation(buildTakeBack(control)),
      'computer.watch': kit.operation(buildWatch(control)),
      'computer.take-over': kit.operation(buildTakeOver(control)),
      'computer.hand-back': kit.operation(buildHandBack(control)),
      'computer.read': kit.operation(buildReadComputer()),
    },
    projections: [kit.projection(computerProjection)],
    workers: [createStayAwake(control), createTellWatching(control), buildClearSites(desktop)],
  });

  const watch: LiveConnection = {
    operation: 'computer.watch',
    maxWaitingBytes: MAX_WAITING_BYTES,
    open: (value, socket) =>
      openLiveWatch(
        { live, desktop, now: () => options.clock.now() },
        watchOutput.parse(value),
        socket,
      ),
  };

  const clearSite = kit.port(async (tx, origins: readonly string[]): Promise<void> => {
    await tx.append({
      kind: COMPUTER_KINDS.siteNoted,
      subject: tx.newSubject(CLEARING_SUBJECT_TYPE),
      payload: { origins: [...origins] },
    });
  });

  return {
    feature,

    // The live view, for the web server.
    watch,

    // For features that type into a page: the view of a page, the fill, where it landed, and a copy
    // of the page.
    readView: kit.readPort((tx, viewID: string) => readBrowserView(tx, viewID, desktop.run)),
    ...createPagePorts(desktop),

    // Notes sites whose sign-ins are to go from the browser, which the next opening of it does first.
    clearSite,

    // The open ask to take over, for notifications.
    waiting: {
      wakesOn: [DESKTOP_SUBJECT_TYPE],
      read: kit.readPort(readWaitingAsks),
    },
  };
}
