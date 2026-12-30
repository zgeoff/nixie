import type { Page } from 'playwright-core';
import { NOT_ON_PRESS } from './constants.ts';

// Puts a solved widget's token into every frame the tab shows: each response field a form submits,
// and the page's own callback when the widget names one in data-callback. A callback that waits for a
// press stays uncalled. The script is a string, because the guest's own code cannot type the page.
export async function injectSolutionToken(page: Page, token: string): Promise<void> {
  for (const frame of page.frames()) {
    try {
      await frame.evaluate(buildInjectionScript(token));
    } catch {
      // a frame that closes or refuses the script leaves the rest to try
    }
  }
}

function buildInjectionScript(token: string): string {
  return `(() => {
  const answer = ${JSON.stringify(token)};
  const setToken = (element) => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.value = answer;
    }
    element.textContent = answer;
  };
  document.querySelectorAll('#g-recaptcha-response, [name="g-recaptcha-response"]').forEach(setToken);
  document.querySelectorAll('[name="cf-turnstile-response"]').forEach(setToken);
  const call = (widget) => {
    const name = widget && widget.getAttribute('data-callback');
    if (!name) return;
    const callback = globalThis[name];
    if (typeof callback === 'function') callback(answer);
  };
  call(document.querySelector('.g-recaptcha${NOT_ON_PRESS}'));
  call(document.querySelector('.cf-turnstile'));
})()`;
}
