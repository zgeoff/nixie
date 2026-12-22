import type { ComputerChallenge } from '@heynixie/wire/computer';
import type { Frame, Page } from 'playwright-core';

// Hosts of the frames that a CAPTCHA or human check loads, each with the path its challenge frame
// lives under, when the host serves more than the challenge.
const challengeFrames: readonly { readonly host: string; readonly pathPrefix: string }[] = [
  { host: 'google.com', pathPrefix: '/recaptcha/' },
  { host: 'recaptcha.net', pathPrefix: '/recaptcha/' },
  { host: 'hcaptcha.com', pathPrefix: '/' },
  { host: 'challenges.cloudflare.com', pathPrefix: '/' },
  { host: 'arkoselabs.com', pathPrefix: '/' },
  { host: 'funcaptcha.com', pathPrefix: '/' },
];

// The widget and interstitial markers of a challenge, by class or ID, never by text. The
// interstitial's form counts only with the Cloudflare token in its action: any site may name a form
// challenge-form.
const challengeSelector = [
  '.g-recaptcha',
  '.h-captcha',
  '.cf-turnstile',
  '#cf-challenge-running',
  '#cf-please-wait',
  'form#challenge-form[action*="__cf_chl"]',
  '#cf-chl-widget',
  '#FunCaptcha',
  '[data-arkose-public-key]',
].join(',');

// Whether the address of a frame is that of a known challenge: the host or a subdomain of it, and
// a path under the host's challenge prefix.
export function isChallengeFrameURL(address: string): boolean {
  if (!URL.canParse(address)) {
    return false;
  }

  const url = new URL(address);

  return challengeFrames.some(
    (frame) =>
      (url.hostname === frame.host || url.hostname.endsWith(`.${frame.host}`)) &&
      url.pathname.startsWith(frame.pathPrefix),
  );
}

// One cheap look at a tab for a CAPTCHA or human check. A widget that names a sitekey is reported
// with it, so the connector can hand it to a solving service; every other check is other. A frame
// whose widget already holds a token, and a page mid-navigation or closed, count as having none.
export async function readChallenge(page: Page): Promise<ComputerChallenge | null> {
  try {
    const answered = new Set<Frame>();

    // every frame is searched, because a widget sits in a frame of the site's own while its
    // provider's frame has not loaded
    for (const frame of page.frames()) {
      const widget = await readFrameWidget(frame);

      if (widget === null) {
        continue;
      }

      if (widget.answered) {
        answered.add(frame);
        continue;
      }

      return {
        kind: 'widget',
        family: widget.family,
        siteKey: widget.siteKey,
        pageURL: readSolveURL(page.url()),
      };
    }

    // a widget that was answered keeps its provider's frame mounted, so the frames count as a
    // challenge only while no widget holds a token
    if (answered.size === 0 && page.frames().some((frame) => isChallengeFrameURL(frame.url()))) {
      return { kind: 'other' };
    }

    const counts = await Promise.all(
      page.frames().map((frame) =>
        answered.has(frame)
          ? Promise.resolve(0)
          : frame
              .locator(challengeSelector)
              .count()
              .catch(() => 0),
      ),
    );

    return counts.some((count) => count > 0) ? { kind: 'other' } : null;
  } catch {
    return null;
  }
}

// The widgets a solving service can answer, each with the family the service names it. The sitekey
// sits in the widget element's data-sitekey, and the response field is where a solved token lands.
const widgetSelectors = [
  {
    selector: '.g-recaptcha',
    family: 'recaptcha_v2',
    response: '#g-recaptcha-response, [name="g-recaptcha-response"]',
  },
  { selector: '.cf-turnstile', family: 'turnstile', response: '[name="cf-turnstile-response"]' },
] as const;

// What a frame's widget shows: answered, or unanswered with the family the service names it and
// its sitekey.
type FrameWidget =
  | { readonly answered: true }
  | {
      readonly answered: false;
      readonly family: 'recaptcha_v2' | 'turnstile';
      readonly siteKey: string;
    };

// The first solvable widget a frame shows, or null when it shows none. A widget whose response
// field already holds a token counts as answered.
async function readFrameWidget(frame: Frame): Promise<FrameWidget | null> {
  for (const widget of widgetSelectors) {
    const widgets = frame.locator(`${widget.selector}[data-sitekey]`);

    // the count is read first, because an attribute read waits for its element
    const count = await widgets.count().catch(() => 0);

    if (count === 0) {
      continue;
    }

    const holdsToken = await readResponseHeld(frame, widget.response);

    if (holdsToken) {
      return { answered: true };
    }

    const first = widgets.first();

    // oxlint-disable-next-line unicorn/prefer-dom-node-dataset -- Playwright's locator has no dataset
    const siteKey = await first.getAttribute('data-sitekey').catch(() => null);

    if (siteKey !== null) {
      return { answered: false, family: widget.family, siteKey };
    }
  }

  return null;
}

// Whether any of the widget's response fields holds a token, read by a script because the guest's
// own code cannot type the page's DOM.
async function readResponseHeld(frame: Frame, response: string): Promise<boolean> {
  try {
    return (
      (await frame.evaluate(`(() => {
  const fields = document.querySelectorAll(${JSON.stringify(response)});
  return [...fields].some((field) => field.value !== '' || field.textContent !== '');
})()`)) === true
    );
  } catch {
    return false;
  }
}

// The address a solving service is told about: the page's origin alone, because a path, a query or
// a fragment can hold an ID or a token that the person never meant to send out, and a widget's
// sitekey is bound to the site's domain, not to a page of it.
function readSolveURL(address: string): string {
  if (!URL.canParse(address)) {
    return address;
  }

  return new URL(address).origin;
}
