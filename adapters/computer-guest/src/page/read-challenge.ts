import type { PageChallenge } from '@heynixie/computer-wire';
import type { Frame, Page } from 'playwright-core';
import { NOT_ON_PRESS } from '../browser/constants.ts';
import { readWithin } from '../screen/read-within.ts';

// Hosts of the frames that a CAPTCHA or human check loads, each with the path its challenge frame
// lives under, when the host serves more than the challenge.
const CHALLENGE_FRAMES: readonly { readonly host: string; readonly pathPrefix: string }[] = [
  { host: 'google.com', pathPrefix: '/recaptcha/' },
  { host: 'recaptcha.net', pathPrefix: '/recaptcha/' },
  { host: 'hcaptcha.com', pathPrefix: '/' },
  { host: 'challenges.cloudflare.com', pathPrefix: '/' },
  { host: 'arkoselabs.com', pathPrefix: '/' },
  { host: 'funcaptcha.com', pathPrefix: '/' },
];

// Whether the address of a frame is that of a known challenge: the host or a subdomain of it, and
// a path under the host's challenge prefix. A reCAPTCHA that only shows its badge says that its size
// is invisible.
export function isChallengeFrameURL(address: string): boolean {
  if (!URL.canParse(address)) {
    return false;
  }

  const url = new URL(address);

  return CHALLENGE_FRAMES.some(
    (frame) =>
      (url.hostname === frame.host || url.hostname.endsWith(`.${frame.host}`)) &&
      url.pathname.startsWith(frame.pathPrefix) &&
      url.searchParams.get('size') !== 'invisible',
  );
}

// One cheap look at a page for a CAPTCHA or human check. A widget that names a sitekey is reported
// with it, so a solving service can answer it. Every other check is other. A frame whose widget
// already holds a token, or a closed one, counts as having none, and a busy one by its address.
export async function readChallenge(
  page: Page,
  busy: ReadonlySet<Frame>,
): Promise<PageChallenge | null> {
  // every frame is searched, because a widget sits in a frame of the site's own while its
  // provider's frame has not loaded
  const looks = await Promise.all(
    page
      .frames()
      .filter((frame) => !busy.has(frame))
      .map((frame) => readWithin(readFrameLook(frame))),
  );

  const widgets = looks.flatMap((look) => look?.widget ?? []);

  for (const widget of widgets) {
    if (!widget.answered) {
      return { kind: 'widget', family: widget.family, siteKey: widget.siteKey };
    }
  }

  // a widget that was answered keeps its provider's frame mounted, so the frames count as a
  // challenge only while no widget holds a token
  if (widgets.length === 0) {
    const frames = page.frames().filter((frame) => isChallengeFrameURL(frame.url()));

    const shown = await Promise.all(frames.map((frame) => readWithin(readFrameShown(frame))));

    // a frame that is too busy to tell counts as shown, and one that closed meanwhile does not
    if (frames.some((frame, index) => shown[index] !== false && !frame.isDetached())) {
      return { kind: 'other' };
    }
  }

  return looks.some((look) => look !== null && look.widget === null && look.hasMark)
    ? { kind: 'other' }
    : null;
}

// What a frame's widget shows: answered, or unanswered with the family the service names it and
// its sitekey.
type FrameWidget =
  | { readonly answered: true }
  | {
      readonly answered: false;
      readonly family: 'recaptcha_v2' | 'turnstile';
      readonly siteKey: string;
    };

interface FrameLook {
  readonly widget: FrameWidget | null;

  // whether the frame shows any marker of a challenge
  readonly hasMark: boolean;
}

// The widget and interstitial markers of a challenge, by class or ID, never by text. The
// interstitial's form counts only with the Cloudflare token in its action: any site may name a form
// challenge-form.
const CHALLENGE_SELECTOR = [
  `.g-recaptcha${NOT_ON_PRESS}`,
  `.h-captcha${NOT_ON_PRESS}`,
  '.cf-turnstile',
  '#cf-challenge-running',
  '#cf-please-wait',
  'form#challenge-form[action*="__cf_chl"]',
  '#cf-chl-widget',
  '#FunCaptcha',
  '[data-arkose-public-key]',
].join(',');

async function readFrameLook(frame: Frame): Promise<FrameLook> {
  const widget = await readFrameWidget(frame);
  const marks = await frame.locator(CHALLENGE_SELECTOR).count();

  return { widget, hasMark: marks > 0 };
}

// The widgets a solving service can answer, each with the family the service names it. The sitekey
// sits in the widget element's data-sitekey, and the response field is where a solved token lands.
const WIDGET_SELECTORS = [
  {
    selector: `.g-recaptcha${NOT_ON_PRESS}`,
    family: 'recaptcha_v2',
    response: '#g-recaptcha-response, [name="g-recaptcha-response"]',
  },
  { selector: '.cf-turnstile', family: 'turnstile', response: '[name="cf-turnstile-response"]' },
] as const;

// The first solvable widget a frame shows, or null when it shows none. A widget whose response
// field already holds a token counts as answered.
async function readFrameWidget(frame: Frame): Promise<FrameWidget | null> {
  for (const widget of WIDGET_SELECTORS) {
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

// Whether the page shows a frame. A provider keeps the frame of its puzzle hidden until it asks one.
async function readFrameShown(frame: Frame): Promise<boolean> {
  const element = await frame.frameElement();

  try {
    return await element.isVisible();
  } finally {
    await element.dispose();
  }
}
