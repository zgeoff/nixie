import { buildPageDataWorker } from './data/build-page-data-worker.ts';
import { createPageData } from './data/create-page-data.ts';
import { defineScreensKit } from './define-screens-kit.ts';
import { buildPreviewWidget } from './draw/build-preview-widget.ts';
import { buildPreview } from './draw/build-preview.ts';
import { createDrawSandboxes } from './draw/create-draw-sandboxes.ts';
import { buildAddInstance } from './instances/build-add-instance.ts';
import { buildSendToPage } from './instances/build-send-to-page.ts';
import { buildSetInputs } from './instances/build-set-inputs.ts';
import { buildListLayouts } from './layout/build-list-layouts.ts';
import { buildPlace } from './layout/build-place.ts';
import { buildRemoveLayout } from './layout/build-remove-layout.ts';
import { buildRestoreLayout } from './layout/build-restore-layout.ts';
import { buildSaveLayout } from './layout/build-save-layout.ts';
import { buildSetLayout } from './layout/build-set-layout.ts';
import { createLiveScreens } from './live/create-live-screens.ts';
import { buildDisconnectWorker } from './operations/build-disconnect-worker.ts';
import { buildList } from './operations/build-list.ts';
import { buildRead } from './operations/build-read.ts';
import { buildRemove } from './operations/build-remove.ts';
import { buildSetIdle } from './operations/build-set-idle.ts';
import { buildShow } from './operations/build-show.ts';
import { buildSwitch } from './operations/build-switch.ts';
import { buildView } from './operations/build-view.ts';
import { writeRemoved } from './operations/write-removed.ts';
import { buildAddPackage } from './packages/build-add-package.ts';
import { answerPage } from './serve/answer-page.ts';
import { createTickets } from './serve/create-tickets.ts';
import { followScreen } from './serve/follow-screen.ts';
import { makeReadScreens } from './serve/make-read-screens.ts';
import type { ScreensHost, ServedScreens } from './serve/types.ts';
import { writeScreenConnected } from './serve/write-screen-connected.ts';
import { buildChangeSignal } from './state/build-change-signal.ts';
import { packagesProjection } from './state/packages-projection.ts';
import { readScreenRow } from './state/read-screen-row.ts';
import { screensProjection } from './state/screens-projection.ts';
import { widgetsProjection } from './state/widgets-projection.ts';
import { buildTap } from './taps/build-tap.ts';
import { createTapLimits } from './taps/create-tap-limits.ts';
import type { ScreensOptions, ScreensParts, ScreensRead, SessionEnd } from './types.ts';
import { buildEditWidget } from './widgets/build-edit-widget.ts';
import { buildForgetWidget } from './widgets/build-forget-widget.ts';
import { buildListWidgets } from './widgets/build-list-widgets.ts';
import { buildPublishWidget } from './widgets/build-publish-widget.ts';
import { buildReadWidget } from './widgets/build-read-widget.ts';
import { buildRestore } from './widgets/build-restore.ts';
import { buildRetire } from './widgets/build-retire.ts';
import { buildWriteWidget } from './widgets/build-write-widget.ts';
import { createWidgetVersions } from './widgets/create-widget-versions.ts';

// The wall screens: what each one shows, the widgets that the assistant writes for them, and the taps
// that come back.
export function createScreens(options: ScreensOptions) {
  const versions = createWidgetVersions();
  const tickets = createTickets();
  const drawing = options.drawing;
  const drawSandboxes = drawing === null ? null : createDrawSandboxes(drawing.image);
  const kit = defineScreensKit(options, versions, drawSandboxes);

  const parts: ScreensParts = {
    options,
    versions,
    live: createLiveScreens(),
    files: kit.uses.files,
    taps: createTapLimits(),
    data: createPageData(),
    drawing:
      drawing === null || drawSandboxes === null
        ? null
        : { sandboxes: drawSandboxes, clock: drawing.clock, readPage: drawing.readPage },
    deliver: kit.uses.messages.deliver,
    fire: kit.uses.triggers.fire,
  };

  const readWith = kit.readPort(
    async (tx, work: (tx: ScreensRead) => Promise<void>): Promise<void> => {
      await work(tx);
    },
  );

  const connect = kit.port((tx, screenID: string) => writeScreenConnected(tx, parts, screenID));

  return {
    feature: kit.feature({
      about: 'Your wall screens, the widgets on them, and the taps that come back.',
      operations: {
        'screens.view': buildView(kit, parts),
        'screens.switch': buildSwitch(kit, parts),
        'screens.tap': buildTap(kit, parts),
        'screens.list': buildList(kit, parts),
        'screens.read': buildRead(kit),
        'screens.show': buildShow(kit, parts),
        'screens.set-idle': buildSetIdle(kit, parts),
        'screens.set-layout': buildSetLayout(kit),
        'screens.place': buildPlace(kit, parts),
        'screens.save-layout': buildSaveLayout(kit),
        'screens.restore-layout': buildRestoreLayout(kit, parts),
        'screens.list-layouts': buildListLayouts(kit),
        'screens.remove-layout': buildRemoveLayout(kit),
        'screens.remove': buildRemove(kit, parts),
        'screens.preview': buildPreview(kit, parts),
        'screens.preview-widget': buildPreviewWidget(kit, parts),
        'screens.add-package': buildAddPackage(kit, parts),
        'screens.write-widget': buildWriteWidget(kit, parts),
        'screens.edit-widget': buildEditWidget(kit, parts),
        'screens.publish-widget': buildPublishWidget(kit, parts),
        'screens.add-instance': buildAddInstance(kit, parts),
        'screens.set-inputs': buildSetInputs(kit, parts),
        'screens.send-to-page': buildSendToPage(kit, parts),
        'screens.list-widgets': buildListWidgets(kit, parts),
        'screens.read-widget': buildReadWidget(kit, parts),
        'screens.retire': buildRetire(kit, parts),
        'screens.restore': buildRestore(kit, parts),
        'screens.forget-widget': buildForgetWidget(kit, parts),
      },
      projections: [versions.projection, screensProjection, widgetsProjection, packagesProjection],
      inMemory: [buildChangeSignal(parts.live, tickets)],
      workers: [buildDisconnectWorker(kit, parts), buildPageDataWorker(kit, parts)],
    }),

    // Takes away the screen of a session that you signed out. One whose session lapsed stays on the
    // list, with its layouts, until you remove it.
    handleSessionEnd: kit.port(async (tx, sessionID: string, how: SessionEnd): Promise<void> => {
      const row = how === 'signed-out' ? await readScreenRow(tx, { sessionID }) : null;

      if (row !== null) {
        await writeRemoved(tx, parts, row.screen_id);
      }
    }),

    // The web server's side: the connection of each screen, and the pages in its frames.
    serve: (host: ScreensHost): ServedScreens => {
      const served = {
        screens: parts,
        tickets,
        read: makeReadScreens(host, readWith),
        connect: (screenID: string) => host.write((wired) => connect(wired, screenID)),
        clock: host.clock,
      };

      return {
        view: {
          operation: 'screens.view',
          open: (value, socket) => followScreen(served, value, socket),
        },
        page: {
          name: 'screens',
          answer: (path, asked) => answerPage(served, path, asked.origin),
        },
      };
    },
  };
}
