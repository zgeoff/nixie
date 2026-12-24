import type { Front, GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import { probeCardShown } from '../browser/probe-card-shown.ts';
import type { Picture } from '../page/take-picture.ts';
import { readPicture } from '../page/take-picture.ts';
import { parseChord } from './parse-chord.ts';
import type { ScreenCheck } from './pick-screen-refusal.ts';
import { pickScreenRefusal } from './pick-screen-refusal.ts';
import type { Screen } from './read-front.ts';
import { describeFront, readTarget } from './read-front.ts';
import type { Chord, ScreenSelection } from './types.ts';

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
      return { kind: 'screen', picture: await takeScreen(options) };
    }

    return actOnScreen(options, ask, signal);
  };
}

async function takeScreen(options: ScreenAnswererOptions): Promise<Picture> {
  const bytes = await options.driver.capture();

  return readPicture(Buffer.from(bytes));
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

  const target =
    planned.selection.kind === 'focus' ? front : await readTarget(options, planned.selection);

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

  await match(ask)
    .with({ kind: 'screen-click' }, (click) => driver.click(click.x, click.y, click.button))
    .with({ kind: 'screen-scroll' }, (scroll) => driver.scroll(scroll.x, scroll.y, scroll.by))
    .with({ kind: 'screen-type', typed: { kind: 'text' } }, (type) =>
      driver.typeText(type.typed.text),
    )
    .with({ kind: 'screen-type' }, () => driver.pressChord(planned.chord))
    .exhaustive();

  await options.clock.sleep(options.settleMs);

  // the input has landed by now, so a picture that can't be taken never fails the act
  const picture = await toSettledResult(takeScreen(options));

  return { kind: 'screen', picture: picture.status === 'fulfilled' ? picture.value : null };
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

export function isExpectedFront(front: Front, expected: ScreenActAsk['expect']): boolean {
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
