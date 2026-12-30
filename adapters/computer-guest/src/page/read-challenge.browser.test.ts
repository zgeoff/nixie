import { expect, test } from 'bun:test';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { readShownPage, startTestBrowser } from '../test-utils/start-test-browser.ts';
import { isChallengeFrameURL } from './read-challenge.ts';

function setupTest() {
  return startTestBrowser({
    pages: {
      '/plain': '<title>Plain</title>just a page',
      '/recaptcha-frame': buildFramePage(
        (port) => `https://www.google.com:${port}/recaptcha/api2/anchor?k=site`,
      ),
      '/hcaptcha-widget': '<div class="h-captcha" data-sitekey="k"></div>',
      '/hcaptcha-frame': buildFramePage(
        (port) => `https://newassets.hcaptcha.com:${port}/captcha/v1/frame`,
      ),
      '/recaptcha-widget': '<div class="g-recaptcha" data-sitekey="k"></div>',
      '/turnstile-widget': '<div class="cf-turnstile" data-sitekey="t"></div>',
      '/interstitial':
        '<form id="challenge-form" action="/?__cf_chl_f_tk=abc" method="POST"></form>',
      '/ordinary-form': '<form id="challenge-form" action="/submit"><input name="answer"></form>',
      '/own-frame-widget': buildFramePage(
        (port) => `https://shop.example:${port}/recaptcha-widget`,
      ),
      '/recaptcha-answered':
        '<div class="g-recaptcha" data-sitekey="k"></div><textarea id="g-recaptcha-response">already-answer</textarea>',
      '/recaptcha-inject': `<script>function solved(token) { document.getElementById('out').textContent = 'solved ' + token; }</script>
        <div class="g-recaptcha" data-sitekey="k" data-callback="solved"></div>
        <textarea id="g-recaptcha-response"></textarea><p id="out">waiting</p>`,
      '/recaptcha-badge': buildFramePage(
        (port) => `https://www.google.com:${port}/recaptcha/api2/anchor?k=site&size=invisible`,
      ),
      '/hidden-puzzle': (_, port) =>
        new Response(
          `Sign up<div style="visibility: hidden"><iframe src="https://www.google.com:${String(port)}/recaptcha/api2/bframe"></iframe></div>`,
          { headers: { 'Content-Type': 'text/html' } },
        ),
      '/recaptcha-button':
        '<form><button class="g-recaptcha" data-sitekey="k" data-callback="send">Send</button></form>',
      '/recaptcha-invisible':
        '<div class="g-recaptcha" data-sitekey="k" data-callback="send" data-size="invisible"></div>',
      '/hcaptcha-button':
        '<form><button class="h-captcha" data-sitekey="k" data-callback="send">Send</button></form>',
      '/turnstile-beside-button': `<p id="out">waiting</p>
        <script>function send() { document.getElementById('out').textContent = 'sent'; }</script>
        <button class="g-recaptcha" data-sitekey="k" data-callback="send">Subscribe</button>
        <div class="cf-turnstile" data-sitekey="t"></div><input type="hidden" name="cf-turnstile-response">`,
      '/arkose-frame': buildFramePage((port) => `https://client-api.arkoselabs.com:${port}/fc/gc/`),
      '/words-only':
        'Please complete the CAPTCHA to verify you are human. recaptcha hcaptcha turnstile',
      '/recaptcha/api2/anchor': 'anchor',
      '/recaptcha/api2/bframe': 'puzzle',
      '/captcha/v1/frame': 'frame',
      '/fc/gc/': 'arkose',
    },
  });
}

test.each([
  ['https://www.google.com/recaptcha/api2/anchor?k=1', true],
  ['https://www.recaptcha.net/recaptcha/enterprise/anchor', true],
  ['https://www.google.com/recaptcha/api2/anchor?k=1&size=normal', true],
  ['https://www.google.com/recaptcha/api2/anchor?k=1&size=invisible', false],
  ['https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html', true],
  ['https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile', true],
  ['https://client-api.arkoselabs.com/fc/gc/', true],
  ['https://www.google.com/maps/embed', false],
  ['https://example.com/recaptcha/api2/anchor', false],
  ['https://notgoogle.com/recaptcha/', false],
  ['about:blank', false],
  ['not a url', false],
])('it reads the frame address %s as a challenge: %p', (address, expected) => {
  expect(isChallengeFrameURL(address)).toBe(expected);
});

test.each([
  ['a plain page', '/plain'],
  ['an ordinary form that is named like one', '/ordinary-form'],
  ['words that only talk about one', '/words-only'],
  ['a reCAPTCHA badge', '/recaptcha-badge'],
  ['a puzzle frame that stays hidden', '/hidden-puzzle'],
  ['a button that reCAPTCHA checks on a press', '/recaptcha-button'],
  ['an invisible reCAPTCHA', '/recaptcha-invisible'],
  ['a button that hCaptcha checks on a press', '/hcaptcha-button'],
])('it finds no challenge in %s', async (_, path) => {
  const ctx = await setupTest();
  const page = await ctx.open(path);

  expect(page.challenge).toBeNull();
});

test.each([
  ['a reCAPTCHA frame', '/recaptcha-frame'],
  ['an hCaptcha frame', '/hcaptcha-frame'],
  ['an hCaptcha widget', '/hcaptcha-widget'],
  ['the Cloudflare interstitial', '/interstitial'],
  ['an Arkose frame', '/arkose-frame'],
])('it finds the challenge of %s, with no widget to solve', async (_, path) => {
  const ctx = await setupTest();
  const page = await ctx.open(path);

  expect(page.challenge).toStrictEqual({ kind: 'other' });
});

test.each([
  { title: 'reCAPTCHA', path: '/recaptcha-widget', family: 'recaptcha_v2', siteKey: 'k' },
  { title: 'Turnstile', path: '/turnstile-widget', family: 'turnstile', siteKey: 't' },
  {
    title: 'Turnstile beside a button',
    path: '/turnstile-beside-button',
    family: 'turnstile',
    siteKey: 't',
  },
  { title: 'framed', path: '/own-frame-widget', family: 'recaptcha_v2', siteKey: 'k' },
])('it reports a $title widget with its family and sitekey', async (row) => {
  const ctx = await setupTest();
  const page = await ctx.open(row.path);

  expect(page.challenge).toStrictEqual({
    kind: 'widget',
    family: row.family,
    siteKey: row.siteKey,
  });
});

test('it counts a widget that already holds a token as answered', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/recaptcha-answered');

  expect(page.challenge).toBeNull();
});

test('it injects a solved token into the response field and the page callback', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/recaptcha-inject');

  const reply = await ctx.answer({
    kind: 'solve',
    tab: page.tab,
    page: page.page,
    answer: 'tok-9',
    withPicture: false,
  });

  const after = readShownPage(reply);

  expect({ challenge: after.challenge, text: after.text }).toStrictEqual({
    challenge: null,
    text: expect.stringContaining('solved tok-9'),
  });
});

test('it answers a widget without calling what a button beside it sends', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/turnstile-beside-button');

  const reply = await ctx.answer({
    kind: 'solve',
    tab: page.tab,
    page: page.page,
    answer: 'tok-9',
    withPicture: false,
  });

  const after = readShownPage(reply);

  expect({ challenge: after.challenge, text: after.text }).toStrictEqual({
    challenge: null,
    text: expect.stringContaining('waiting'),
  });
});

test('it hands no answer to a page that has moved on', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/recaptcha-inject');

  await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  const reply = await ctx.answer({
    kind: 'solve',
    tab: page.tab,
    page: page.page,
    answer: 'tok-9',
    withPicture: false,
  });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'changed', mayHaveActed: false });
});

test('it checks the tab it is asked about, and not the one opened last', async () => {
  const ctx = await setupTest();

  await ctx.open('/recaptcha-frame');
  await ctx.open('/plain');

  const first = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });
  const second = await ctx.answer({ kind: 'read', tab: 't2', withPicture: false });

  expect([readShownPage(first).challenge, readShownPage(second).challenge]).toStrictEqual([
    { kind: 'other' },
    null,
  ]);
});
