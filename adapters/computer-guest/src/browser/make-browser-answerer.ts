import type { GuestAsk } from '@heynixie/computer-wire';
import { match } from 'ts-pattern';
import { actOnControl } from './act-on-control.ts';
import { awaitSettledPage } from './await-settled-page.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { closePage } from './close-page.ts';
import { ACTION_LIMIT_MS } from './constants.ts';
import type { WriteDownload } from './download-from-control.ts';
import { downloadFromControl } from './download-from-control.ts';
import { fillControl } from './fill-control.ts';
import { followLink } from './follow-link.ts';
import { goTab, readTabReply } from './go-tab.ts';
import { injectSolutionToken } from './inject-solution-token.ts';
import { openTab } from './open-tab.ts';
import { parseWebAddress } from './parse-web-address.ts';
import { pictureControl } from './picture-control.ts';
import { probeCardHeld } from './probe-card-held.ts';
import { scrollTab } from './scroll-tab.ts';
import type { RunAct } from './settle-by-abort.ts';
import { settleByAbort } from './settle-by-abort.ts';
import type { BrowserState, Tab } from './types.ts';

export type BrowserAsk = Extract<
  GuestAsk,
  {
    kind:
      | 'open'
      | 'navigate'
      | 'reload'
      | 'read'
      | 'picture-control'
      | 'scroll'
      | 'close'
      | 'click'
      | 'fill'
      | 'download'
      | 'solve';
  }
>;

export type AnswerBrowserAsk = (ask: BrowserAsk, signal: AbortSignal) => Promise<TabReply>;

export interface BrowserAnswererOptions {
  readonly checkDownload?: (origin: string) => Promise<boolean>;
  readonly state: BrowserState;
  readonly writeDownload: WriteDownload;
}

// what does something on the page before it reads it
const ACTS: ReadonlySet<BrowserAsk['kind']> = new Set([
  'scroll',
  'click',
  'fill',
  'download',
  'solve',
]);

// Answers each ask about the browser's tabs.
export function makeBrowserAnswerer(options: BrowserAnswererOptions): AnswerBrowserAsk {
  return (ask, signal) => {
    if (ask.kind === 'open') {
      return openTab(options.state, ask, signal);
    }

    const tab = options.state.tabs.get(ask.tab);

    if (tab === undefined) {
      return Promise.resolve(buildStop('gone'));
    }

    return settleByAbort(
      (runAct) => answerTab(tab, ask, { ...options, signal, runAct }),
      signal,
      buildStop('failed', { mayHaveActed: ACTS.has(ask.kind) }),
    );
  };
}

interface TabContext extends BrowserAnswererOptions {
  readonly signal: AbortSignal;
  readonly runAct: RunAct;
}

// What a tab doesn't do while a card field holds what nixie typed: a press could pay outside the
// total that was approved, and a picture would show the card.
const CARD_STOPS: ReadonlySet<BrowserAsk['kind']> = new Set([
  'picture-control',
  'scroll',
  'click',
  'fill',
  'download',
  'solve',
]);

async function answerTab(
  tab: Tab,
  ask: Exclude<BrowserAsk, { kind: 'open' }>,
  context: TabContext,
): Promise<TabReply> {
  const isCardHeld = await probeCardHeld(tab);

  if (context.signal.aborted) {
    return buildStop('failed');
  }

  return isCardHeld && CARD_STOPS.has(ask.kind)
    ? buildStop('card-held')
    : runTabAsk(tab, ask, context);
}

function runTabAsk(
  tab: Tab,
  ask: Exclude<BrowserAsk, { kind: 'open' }>,
  context: TabContext,
): Promise<TabReply> {
  return match(ask)
    .with({ kind: 'navigate' }, (navigate) => {
      const address = parseWebAddress(navigate.url);

      return address === null
        ? Promise.resolve(buildStop('failed'))
        : goTab(tab, { address, withPicture: navigate.withPicture });
    })
    .with({ kind: 'reload' }, (reload) =>
      goTab(tab, { address: null, withPicture: reload.withPicture }),
    )
    .with({ kind: 'read' }, (read) =>
      readTabReply(tab, {
        withPicture: read.withPicture,
        withheld: read.withheld ?? [],
        hasActed: false,
      }),
    )
    .with({ kind: 'picture-control' }, (picture) => pictureControl(tab, picture))
    .with({ kind: 'scroll' }, (scroll) => scrollTab(tab, scroll, context.runAct))
    .with({ kind: 'close' }, async () => {
      const closed = await context.runAct(() => closePage(context.state, tab.page));

      return closed === 'given-up' ? buildStop('failed') : ({ kind: 'done' } as const);
    })
    .with({ kind: 'click', expect: { isPlainLink: true } }, (click) =>
      followLink(tab, click, context.signal),
    )
    .with({ kind: 'click' }, (click) =>
      actOnControl(tab, click, {
        runAct: context.runAct,
        refuse: (facts) => (facts.isSubmit && facts.postsElsewhere ? 'posts-elsewhere' : null),
        run: (element) => element.click({ timeout: ACTION_LIMIT_MS }),
      }),
    )
    .with({ kind: 'fill' }, (fill) =>
      actOnControl(tab, fill, {
        runAct: context.runAct,
        refuse: (facts) => (fill.isSubmitted && facts.postsElsewhere ? 'posts-elsewhere' : null),
        run: (element) => fillControl(element, fill),
      }),
    )
    .with({ kind: 'download' }, (download) => downloadFromControl(tab, download, context))
    .with({ kind: 'solve' }, (solve) => answerSolve(tab, solve, context.runAct))
    .exhaustive();
}

const QUIET_LIMIT_MS = 3000;

// Hands the page the answer to its challenge, and reads what the page makes of it.
async function answerSolve(
  tab: Tab,
  solve: Extract<GuestAsk, { kind: 'solve' }>,
  runAct: RunAct,
): Promise<TabReply> {
  if (tab.documents !== solve.page) {
    return buildStop('changed');
  }

  const solved = await runAct(() => injectSolutionToken(tab.page, solve.answer));

  if (solved === 'given-up') {
    return buildStop('failed');
  }

  await awaitSettledPage(tab, QUIET_LIMIT_MS);

  return readTabReply(tab, { withPicture: solve.withPicture, hasActed: true });
}
