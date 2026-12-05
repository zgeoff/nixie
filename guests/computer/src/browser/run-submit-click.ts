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

// Presses a fill's submit control. A card whose call binds a total gets a guarded click; any other
// fill clicks as an act does.
export async function runSubmitClick(tab: Tab, request: SubmitRequest): Promise<SubmitClick> {
  if (request.isCard && request.expectTotal !== null) {
    return runGuardedClick(tab, { ...request, expectTotal: request.expectTotal });
  }

  const pageTotal = request.isCard ? await readPageTotal(tab) : null;

  await tab.page.evaluate('window.__nixieFill = 1');

  request.progress.hasClicked = true;

  await tab.page.locator(request.selector).click({ timeout: request.timeoutMs });

  return { kind: 'clicked', pageTotal };
}

// the longest the guarded click waits for the control, which took a trial click a moment before
const clickNowMs = 1000;

// Reads the page's text and arms a listener that runs before the page's own and cancels the click
// unless the text is still the same. A click that can't happen at once goes out on no changed page.
async function runGuardedClick(
  tab: Tab,
  request: SubmitRequest & { readonly expectTotal: string },
): Promise<SubmitClick> {
  const page = tab.page;

  const text: unknown = await page.evaluate(buildArmScript(request.selector));

  const pageTotal = typeof text === 'string' ? findPageTotal(text) : null;

  if (pageTotal !== request.expectTotal) {
    return { kind: 'refused', reason: 'total_changed' };
  }

  request.progress.hasClicked = true;

  const isDone = await page
    .locator(request.selector)
    .click({ timeout: clickNowMs })
    .then(() => true)
    .catch(() => false);

  // `left` once the page navigated, which only a click that went out does here
  const state: unknown = await page
    .evaluate(`window.__nixieFill === 1 ? (window.__nixieClick ?? 'none') : 'left'`)
    .catch(() => 'left');

  if (state === 'blocked' || (!isDone && state === 'none')) {
    request.progress.hasClicked = false;

    const isSameTotal = state === 'none' && (await readPageTotal(tab)) === request.expectTotal;

    return { kind: 'refused', reason: isSameTotal ? 'stale_element' : 'total_changed' };
  }

  return { kind: 'clicked', pageTotal };
}

// A script that returns the page's text, and arms a click listener on the window's capture phase for
// the submit control, once. The listener lets the next click through only while the text is the
// same and the control is enabled, and cancels it otherwise.
function buildArmScript(selector: string): string {
  return `(() => {
  const read = () => (document.body ? document.body.innerText : '');
  const text = read();
  window.__nixieArmed = text;
  window.__nixieClick = null;
  if (!window.__nixieGuard) {
    window.__nixieGuard = true;
    window.addEventListener('click', (event) => {
      const control = document.querySelector(${JSON.stringify(selector)});
      if (!control || !(event.target instanceof Node) || !control.contains(event.target)) return;
      const armed = window.__nixieArmed;
      window.__nixieArmed = null;
      if (typeof armed === 'string' && read() === armed && !control.disabled) {
        window.__nixieClick = 'passed';
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      window.__nixieClick = 'blocked';
    }, true);
  }
  window.__nixieFill = 1;
  return text;
})()`;
}
