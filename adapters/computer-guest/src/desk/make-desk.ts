import type { GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import type { LaunchedBrowser } from '../browser/launch-browser.ts';
import type { BrowserAsk } from '../browser/make-browser-answerer.ts';
import { makeBrowserAnswerer } from '../browser/make-browser-answerer.ts';
import { makeBrowserKeeper } from '../browser/make-browser-keeper.ts';
import { removeSiteData } from '../browser/remove-site-data.ts';
import type { Tab } from '../browser/types.ts';
import type { AskContext, Desk, DeskStart } from '../daemon/types.ts';
import { readLanding } from '../fill/read-landing.ts';
import { typeSecrets } from '../fill/type-secrets.ts';
import { readSavedPage } from '../page/read-saved-page.ts';
import { makeScreenAnswerer } from '../screen/make-screen-answerer.ts';
import type { Screen } from '../screen/read-front.ts';
import { readFront, readShownFront } from '../screen/read-front.ts';
import type { DesktopDriver } from '../screen/types.ts';
import type { ShellAnswerer } from '../shell/make-shell-answerer.ts';
import { makeHold } from '../takeover/make-hold.ts';
import { makeOriginLog } from '../takeover/make-origin-log.ts';
import type { ConnectVNC } from '../vnc/types.ts';

export interface DeskOptions {
  readonly start: DeskStart;
  readonly launch: (hasTypedValue: () => boolean) => Promise<LaunchedBrowser>;
  readonly driver: DesktopDriver;
  readonly shell: ShellAnswerer;
  readonly connectScreen: ConnectVNC;

  // the lines that the terminal shows
  readonly readTerminalText: () => Promise<string>;
  readonly clock: Clock;
}

// how long the display takes to show the result of an input
const SCREEN_SETTLE_MS = 300;

// how long a bank's check gets to show after a payment
const BANK_CHECK_SETTLE_MS = 3000;

// Joins the browser, the screen, the terminal and the files into the desktop that the asks drive.
// The browser starts at the first ask that needs it.
export function makeDesk(options: DeskOptions): Desk {
  const originLog = makeOriginLog();

  const keeper = makeBrowserKeeper({
    firstTab: options.start.hello.firstTab,
    launch: options.launch,
    originLog,
  });

  const screen: Screen = { driver: options.driver, findBrowser: keeper.getCurrent };

  const answerScreen = makeScreenAnswerer({
    ...screen,
    clock: options.clock,
    settleMs: SCREEN_SETTLE_MS,
  });

  const hold = makeHold({
    keeper,
    screen,
    originLog,
    readTerminalText: options.readTerminalText,
  });

  const answerBrowser = async (ask: BrowserAsk, context: AskContext): Promise<TabReply> => {
    // a tab closes with its browser, so only a new one starts it
    const state = ask.kind === 'open' ? await keeper.open() : keeper.getCurrent();

    if (state === null) {
      return buildStop('gone');
    }

    const answer = makeBrowserAnswerer({
      state,
      writeDownload: options.shell.writeDownload,
      ...context,
    });

    return answer(ask, context.signal);
  };

  const answerOnTab = (id: string, answer: (tab: Tab) => Promise<TabReply>): Promise<TabReply> => {
    const tab = keeper.getCurrent()?.tabs.get(id);

    return tab === undefined ? Promise.resolve(buildStop('gone')) : answer(tab);
  };

  const answerAsk = (ask: GuestAsk, context: AskContext): Promise<TabReply> =>
    match(ask)
      .with(
        { kind: 'run' },
        { kind: 'read-file' },
        { kind: 'write-file' },
        { kind: 'discard-download' },
        (shell) => options.shell.answer(shell, context.signal),
      )
      .with(
        { kind: 'screen' },
        { kind: 'screen-click' },
        { kind: 'screen-type' },
        { kind: 'screen-scroll' },
        (act) => answerScreen(act, context.signal),
      )
      .with({ kind: 'take-over' }, (taken) => hold.begin(taken.isGoingOn))
      .with({ kind: 'hand-back' }, () => hold.end())
      .with({ kind: 'clear-sites' }, async (clear): Promise<TabReply> => {
        const state = await keeper.open();

        await removeSiteData(state, clear.origins);

        return { kind: 'done' };
      })
      .with({ kind: 'type-secrets' }, (fill) =>
        answerOnTab(fill.tab, (tab) =>
          typeSecrets(tab, fill, {
            ...context,
            sendNews: options.start.sendNews,
            clock: options.clock,
          }),
        ),
      )
      .with({ kind: 'read-landing' }, (landing) =>
        answerOnTab(landing.tab, (tab) =>
          readLanding(tab, landing, {
            signal: context.signal,
            clock: options.clock,
            settleMs: BANK_CHECK_SETTLE_MS,
          }),
        ),
      )
      .with({ kind: 'save-page' }, (save) =>
        answerOnTab(save.tab, (tab) => readSavedPage(tab, save.page)),
      )

      // the daemon ends at this ask, and replies once it has
      .with({ kind: 'end' }, () => Promise.resolve({ kind: 'done' } as const))
      .otherwise((act) => answerBrowser(act, context));

  return {
    answer: async (ask, context) => {
      const reply = await answerAsk(ask, context);

      return addFront(ask, reply, screen);
    },
    openScreen: options.connectScreen,
    stop: keeper.stop,
  };
}

const SHELL_ASKS: ReadonlySet<GuestAsk['kind']> = new Set([
  'run',
  'read-file',
  'write-file',
  'discard-download',
]);

// Adds the window in front to each reply that names one. A command or a file has none to name.
async function addFront(ask: GuestAsk, reply: TabReply, screen: Screen): Promise<GuestReply> {
  if (reply.kind === 'stopped') {
    const front = SHELL_ASKS.has(ask.kind) ? null : await readFront(screen);

    return { ...reply, front };
  }

  // nixie judges the address in front before anybody sees the picture, so one of no known page stays
  if (reply.kind === 'screen') {
    const shown = await readShownFront(screen);

    return { ...reply, picture: shown.isKnown ? reply.picture : null, front: shown.front };
  }

  if (
    reply.kind === 'page' ||
    reply.kind === 'picture' ||
    reply.kind === 'downloaded' ||
    reply.kind === 'handed-back'
  ) {
    return { ...reply, front: await readFront(screen) };
  }

  return reply;
}
