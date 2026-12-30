import type { ConnectionHandlers, ConnectionSocket } from '@heynixie/http-surface';
import type { PageMessage, Scene, ScenePage, ScreenMessage } from '@heynixie/screen-page';
import { pageMessage } from '@heynixie/screen-page';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { LiveTab } from '../live/types.ts';
import { viewOutput } from '../operations/constants.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import { readScene } from './read-scene.ts';
import type { BuiltScene } from './read-scene.ts';
import { sendData } from './send-data.ts';
import { startUpdates } from './start-updates.ts';
import type { ServeParts } from './types.ts';

// Sends one tab what its screen shows, now and after each change, and keeps what the tab reports.
export function followScreen(
  parts: ServeParts,
  value: unknown,
  socket: ConnectionSocket,
): ConnectionHandlers {
  const screenID = viewOutput.parse(value).screenID;
  const live = parts.screens.live;

  const closed = new AbortController();

  const send = (message: ScreenMessage): void => {
    socket.send(JSON.stringify(message));
  };

  const tab: LiveTab = { screenID, send };

  // what the browser was last sent, and as text
  const last: { scene: Scene | null; text: string } = { scene: null, text: '' };

  // What the tab sent before its first scene was read, in order. A tab that connects again reports its
  // pages at once, and only a scene says which pages the screen shows.
  const early: PageMessage[] = [];

  const handleMessage = (message: PageMessage): void => {
    if (message.kind === 'read-data') {
      const page = findPage(last.scene, message.shownID);

      void sendData(parts, { socket, send, signal: closed.signal }, message, page);
    } else {
      writeReport(parts, tab, last.scene, message);
    }
  };

  // Ends the wait for the next thing on the screen that is over by itself.
  const timer = { stop: new AbortController() };
  const isFirstTab = live.listTabs(screenID).length === 0;

  live.addTab(tab);

  const connected = isFirstTab ? toSettledResult(parts.connect(screenID)) : null;

  const update = startUpdates(async () => {
    const connection = await connected;

    if (connection?.status === 'rejected') {
      socket.close();

      return;
    }

    const built = closed.signal.aborted ? null : await readBuilt(parts, screenID);

    if (built === null) {
      socket.close();

      return;
    }

    const text = JSON.stringify(built.scene);

    if (text !== last.text) {
      last.text = text;
      last.scene = built.scene;

      send({ kind: 'scene', scene: built.scene });
    }

    for (const message of early.splice(0)) {
      handleMessage(message);
    }

    timer.stop.abort();

    timer.stop = new AbortController();

    if (built.nextEndAtMs !== null) {
      const signal = AbortSignal.any([timer.stop.signal, closed.signal]);

      void runAt(parts, built.nextEndAtMs, signal, update);
    }
  });

  const unsubscribe = live.subscribe(update);

  update();

  return {
    receive: (data) => {
      const message = parseMessage(data);

      if (message !== null && last.scene === null) {
        early.push(message);
      } else if (message !== null) {
        handleMessage(message);
      }
    },
    closed: () => {
      closed.abort();

      unsubscribe();

      live.removeTab(tab, parts.clock.now());
    },
  };
}

function findPage(scene: Scene | null, shownID: string): ScenePage | null {
  return listPages(scene).find((page) => page.shownID === shownID) ?? null;
}

function listPages(scene: Scene | null): readonly ScenePage[] {
  return (scene?.layout?.regions ?? []).flatMap((region) => region.page ?? []);
}

type Report = Exclude<PageMessage, { readonly kind: 'read-data' }>;

// Keeps a report of the tab. One that names a page which the screen doesn't show counts for nothing.
function writeReport(parts: ServeParts, tab: LiveTab, scene: Scene | null, message: Report): void {
  const live = parts.screens.live;
  const nowMs = parts.clock.now();

  match(message)
    .with({ kind: 'size' }, (report) => {
      const { kind: _kind, ...size } = report;

      live.setSize(tab, size, nowMs);
    })
    .with({ kind: 'views' }, (report) => {
      const views = report.views.filter((view) => findPage(scene, view.shownID) !== null);

      live.setViews(tab, views, listPages(scene), nowMs);
    })
    .with({ kind: 'error' }, (report) => {
      // One of a page that still runs the revision from before a publish counts for nothing.
      if (findPage(scene, report.shownID)?.revision === report.revision) {
        live.addError(report, { atMs: nowMs, message: report.message });
      }
    })
    .exhaustive();
}

// Null once the screen is gone, and when the store closed. The page connects again after that.
async function readBuilt(parts: ServeParts, screenID: string): Promise<BuiltScene | null> {
  try {
    return await parts.read(async (tx) => {
      const row = await readScreenRow(tx, { screenID });

      return row === null ? null : readScene(tx, parts.screens, parts.tickets, row);
    });
  } catch {
    return null;
  }
}

async function runAt(
  parts: Pick<ServeParts, 'clock'>,
  atMs: number,
  signal: AbortSignal,
  work: () => void,
): Promise<void> {
  try {
    await parts.clock.sleep(Math.max(0, atMs - parts.clock.now()), signal);
  } catch {
    return;
  }

  if (!signal.aborted) {
    work();
  }
}

// Null for anything but a message of the page's.
function parseMessage(data: string | Uint8Array): PageMessage | null {
  try {
    return pageMessage.parse(JSON.parse(String(data)));
  } catch {
    return null;
  }
}
