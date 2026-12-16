import { findPageTotal } from './find-page-total';
import { readPageTotal } from './read-page-total';
import type { FillProgress, Tab } from './types';

interface SubmitRequest {
  readonly selector: string;
  readonly expectTotal: string | null;
  readonly isCard: boolean;
  readonly progress: FillProgress;

  // how long an unguarded click waits for the control to take it
  readonly timeoutMs: number;
}

type SubmitClick =
  | { readonly kind: 'clicked'; readonly pageTotal: string | null }
  | { readonly kind: 'refused'; readonly reason: 'total_changed' | 'stale_element' };

// Presses a fill's submit control. A card fill gets a guarded click, which cancels unless the page's
// total is the one the call was prepared on, or still none; any other fill clicks as an act does.
export async function runSubmitClick(tab: Tab, request: SubmitRequest): Promise<SubmitClick> {
  if (request.isCard) {
    return runGuardedClick(tab, request);
  }

  const pageTotal = null;

  await tab.page.evaluate('window.__nixieFill = 1');

  request.progress.hasClicked = true;

  await tab.page.locator(request.selector).click({ timeout: request.timeoutMs });

  return { kind: 'clicked', pageTotal };
}

// A checkout redraws parts of the page for a while after the card is typed, such as its shipping
// line, and a redraw between the arm and the click cancels the click
const guardedTries = 3;

// Presses the control once the page's text holds still, and presses again while the page cancelled
// only on a change that left the total as it was. A changed total ends at once.
async function runGuardedClick(
  tab: Tab,
  request: SubmitRequest,
  triesLeft = guardedTries,
): Promise<SubmitClick> {
  await awaitSteadyText(tab);

  const click = await runGuardedTry(tab, request);

  if (click.kind === 'clicked' || click.reason === 'total_changed' || triesLeft <= 1) {
    return click;
  }

  return runGuardedClick(tab, request, triesLeft - 1);
}

// how often the text is read, and how long it may keep changing before the click goes ahead anyway
const steadyPollMs = 250;
const steadyLimitMs = 3000;

// Waits until the page's text reads the same twice in a row. A page that never holds still gets its
// click armed on the text of the moment, which the guard then compares as before.
async function awaitSteadyText(tab: Tab): Promise<void> {
  const key = `__nixieText${crypto.randomUUID().replaceAll('-', '')}`;

  await tab.page
    .waitForFunction(buildSteadyScript(key), undefined, {
      polling: steadyPollMs,
      timeout: steadyLimitMs,
    })
    .catch(() => null);

  await tab.page.evaluate(`delete window[${JSON.stringify(key)}]`).catch(() => null);
}

function buildSteadyScript(key: string): string {
  return `(() => {
  const text = document.body ? document.body.innerText : '';
  const isSame = window[${JSON.stringify(key)}] === text;
  window[${JSON.stringify(key)}] = text;
  return isSame;
})()`;
}

// the longest the guarded click waits for the control, which took a trial click a moment before
const clickNowMs = 1000;

// Reads the page's text and arms a listener that runs before the page's own and cancels the click
// unless the text is still the same. A click that can't happen at once goes out on no changed page.
async function runGuardedTry(tab: Tab, request: SubmitRequest): Promise<SubmitClick> {
  const page = tab.page;

  // a key the page can't guess, so it can neither read nor set the guard's outcome
  const key = `__nixieClick${crypto.randomUUID().replaceAll('-', '')}`;

  const text: unknown = await page.evaluate(buildArmScript(request.selector, key));

  const pageTotal = typeof text === 'string' ? findPageTotal(text) : null;

  if (pageTotal !== request.expectTotal) {
    await page.evaluate(buildDisarmScript(key)).catch(() => null);

    return { kind: 'refused', reason: 'total_changed' };
  }

  request.progress.hasClicked = true;

  const isDone = await page
    .locator(request.selector)
    .click({ timeout: clickNowMs })
    .then(() => true)
    .catch(() => false);

  // `left` once the page navigated, which only a click that went out does here
  const outcome: unknown = await page.evaluate(buildDisarmScript(key)).catch(() => 'left');

  if (outcome === 'blocked' || (!isDone && outcome === 'none')) {
    request.progress.hasClicked = false;

    const isSameTotal = (await readPageTotal(tab)) === request.expectTotal;

    return { kind: 'refused', reason: isSameTotal ? 'stale_element' : 'total_changed' };
  }

  return { kind: 'clicked', pageTotal };
}

// A script that returns the page's text, and arms a click listener on the window's capture phase for
// the submit control. The listener takes the next click on the control and removes itself. It lets
// the click through only while the text is the same and the control is enabled.
function buildArmScript(selector: string, key: string): string {
  return `(() => {
  const read = () => (document.body ? document.body.innerText : '');
  const text = read();
  const state = { outcome: 'none' };
  const listener = (event) => {
    const control = document.querySelector(${JSON.stringify(selector)});
    if (!control || !(event.target instanceof Node) || !control.contains(event.target)) return;
    window.removeEventListener('click', listener, true);
    if (read() === text && !control.disabled) {
      state.outcome = 'passed';
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    state.outcome = 'blocked';
  };
  state.remove = () => window.removeEventListener('click', listener, true);
  Object.defineProperty(window, ${JSON.stringify(key)}, { value: state, configurable: true });
  window.addEventListener('click', listener, true);
  window.__nixieFill = 1;
  return text;
})()`;
}

// A script that removes the listener and returns its outcome, or `left` on a page that never armed it
function buildDisarmScript(key: string): string {
  return `(() => {
  const state = window[${JSON.stringify(key)}];
  if (!state) return 'left';
  state.remove();
  delete window[${JSON.stringify(key)}];
  return state.outcome;
})()`;
}
