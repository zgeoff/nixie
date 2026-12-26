import { parseChord } from '@heynixie/computer-wire';
import type { Chord, Front, GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { toSettledResult } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import { match } from 'ts-pattern';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import { probeCardShown } from '../browser/probe-card-shown.ts';
import type { Picture } from '../page/take-picture.ts';
import { readPicture } from '../page/take-picture.ts';
import { buildKeyNames } from './build-key-names.ts';
import type { ScreenCheck } from './pick-screen-refusal.ts';
import { isBrowserWithoutTab, pickScreenRefusal } from './pick-screen-refusal.ts';
import type { Screen } from './read-front.ts';
import { describeFront, readTarget } from './read-front.ts';
import type { ScreenSelection, ScreenTarget } from './types.ts';
import { watchShownOrigins } from './watch-shown-origins.ts';

export type ScreenAsk = Extract<
  GuestAsk,
  { kind: 'screen' | 'screen-click' | 'screen-type' | 'screen-scroll' }
>;

export type AnswerScreenAsk = (ask: ScreenAsk, signal: AbortSignal) => Promise<TabReply>;

export interface ScreenAnswererOptions extends Screen {
  readonly clock: Clock;

  // how long the display takes to show the result of an input, before its picture is taken
  readonly settleMs: number;
}

// Answers each ask about the whole desktop. While a window shows a card that nixie typed, the screen
// gives no picture and takes no act.
export function makeScreenAnswerer(options: ScreenAnswererOptions): AnswerScreenAsk {
  return async (ask, signal) => {
    const browser = options.findBrowser();

    const isCardShown = await probeCardShown(browser);

    if (isCardShown) {
      return buildStop('card-held');
    }

    if (ask.kind === 'screen') {
      const taken = await takeScreen(options);

      return { kind: 'screen', ...taken };
    }

    return actOnScreen(options, ask, signal);
  };
}

interface TakenScreen {
  // null while a window shows a page of the browser's own, because nixie can't tell which sites it names
  readonly picture: Picture | null;
  readonly shown: string[];
}

async function takeScreen(options: ScreenAnswererOptions): Promise<TakenScreen> {
  const watch = await watchShownOrigins(options);
  const bytes = await toSettledResult(options.driver.capture());
  const shown = await watch.end();

  if (bytes.status === 'rejected') {
    throw bytes.reason;
  }

  return {
    picture: shown.hasBrowserPage ? null : await readPicture(bytes.value),
    shown: shown.origins,
  };
}

type ScreenActAsk = Exclude<ScreenAsk, { kind: 'screen' }>;

async function actOnScreen(
  options: ScreenAnswererOptions,
  ask: ScreenActAsk,
  signal: AbortSignal,
): Promise<TabReply> {
  const planned = planScreenAct(ask);

  if (planned === null) {
    return buildStop('unknown-keys');
  }

  const front = await readTarget(options, { kind: 'focus' });

  // no act lands anywhere while a browser window of no known tab is in front, so one read is enough
  const isFrontOnly = planned.selection.kind === 'focus' || isBrowserWithoutTab(front);
  const target = isFrontOnly ? front : await readTarget(options, planned.selection);

  const shown = await describeFront(options, front);

  const isExpected = isExpectedFront(shown, ask.expect);
  const refusal = pickScreenRefusal({ front, target, isExpected }, planned.check);

  if (refusal !== null) {
    return buildStop(refusal);
  }

  if (signal.aborted) {
    return buildStop('failed');
  }

  const driver = options.driver;
  const page = findPage(options, front);

  await match(ask)
    .with({ kind: 'screen-click' }, (click) => driver.click(click.x, click.y, click.button))
    .with({ kind: 'screen-scroll' }, (scroll) => driver.scroll(scroll.x, scroll.y, scroll.by))
    .with({ kind: 'screen-type', typed: { kind: 'text' } }, (type) =>
      page === null ? driver.typeText(type.typed.text) : page.keyboard.type(type.typed.text),
    )
    .with({ kind: 'screen-type' }, () =>
      page === null || isBrowserChord(planned.chord)
        ? driver.pressChord(planned.chord)
        : page.keyboard.press(buildKeyNames(planned.chord, 'browser')),
    )
    .exhaustive();

  await options.clock.sleep(options.settleMs);

  // the input has landed by now, so a picture that can't be taken never fails the act
  const taken = await toSettledResult(takeScreen(options));

  return {
    kind: 'screen',
    ...(taken.status === 'fulfilled' ? taken.value : { picture: null, shown: [] }),
  };
}

interface PlannedAct {
  readonly selection: ScreenSelection;
  readonly check: ScreenCheck;
  readonly chord: Chord;
}

// What an act aims at, or null for keys that name no chord. Typing lands on the window in front.
function planScreenAct(ask: ScreenActAsk): PlannedAct | null {
  if (ask.kind === 'screen-type') {
    if (ask.typed.kind === 'text') {
      return { selection: { kind: 'focus' }, check: { kind: 'text' }, chord: [] };
    }

    const chord = parseChord(ask.typed.keys);

    return chord === null
      ? null
      : { selection: { kind: 'focus' }, check: { kind: 'chord', chord }, chord };
  }

  return {
    selection: { kind: 'point', x: ask.x, y: ask.y },
    check: ask.kind === 'screen-click' ? { kind: 'click', y: ask.y } : { kind: 'scroll' },
    chord: [],
  };
}

function isExpectedFront(front: Front, expected: ScreenActAsk['expect']): boolean {
  return match(expected)
    .with(
      { kind: 'browser' },
      (browser) =>
        front.kind === 'browser' &&
        front.tab === browser.tab &&
        front.page === browser.page &&
        front.address === browser.address,
    )
    .with({ kind: 'terminal' }, () => front.kind === 'terminal')
    .with({ kind: 'other' }, (other) => front.kind === 'other' && front.window === other.window)
    .exhaustive();
}

// The page that a browser window shows, or null for any other window. Text and plain keys go to the
// page itself, so none reaches the address bar when the focus was left there.
function findPage(options: ScreenAnswererOptions, target: ScreenTarget): Page | null {
  const id = target.binding.tab;

  return id === undefined ? null : (options.findBrowser()?.tabs.get(id)?.page ?? null);
}

// Whether the browser itself may answer to a chord, such as ctrl+s or f5, which it hears through the
// display alone. Enter never goes that way, because it would open what the address bar holds.
function isBrowserChord(chord: Chord): boolean {
  return (
    chord.at(-1) !== 'enter' &&
    chord.some((name) => name === 'ctrl' || name === 'alt' || /^f\d+$/u.test(name))
  );
}
