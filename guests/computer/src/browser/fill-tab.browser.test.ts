import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import invariant from 'tiny-invariant';
import { makeStubDriver } from '../screen/make-stub-driver';
import { makeBrowserHandler } from './make-browser-handler';
import type { BrowserState } from './types';

async function setupTest() {
  const html = { headers: { 'Content-Type': 'text/html' } };
  const secret = 'Zq7-sample-password-41';

  const home = await mkdtemp(join(tmpdir(), 'fill-'));

  const posted: string[] = [];
  const driven: { state: BrowserState | null } = { state: null };

  const otherSite = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    routes: {
      '/password-frame': new Response(
        '<html><body><input type="password" name="pw" /></body></html>',
        html,
      ),
      '/session': {
        POST: async (request: Request) => {
          const body = await request.text();

          posted.push(body);

          return new Response('elsewhere', html);
        },
      },
    },
  });

  const site = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    routes: {
      '/login': new Response(
        `<html><title>Sign in</title><body>
        <form action="/session" method="post">
          <label for="u">Email address</label><input id="u" name="login" type="text" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/session': {
        POST: async (request: Request) => {
          const body = await request.text();

          posted.push(body);

          return new Response(null, { status: 303, headers: { Location: '/account' } });
        },
      },
      '/account': new Response(
        '<html><title>Account</title><body>Signed in as a member</body></html>',
        html,
      ),
      '/first-step': new Response(
        `<html><title>Step one</title><body>
        <form action="/second-step" method="get">
          <input type="email" name="who" /><button type="submit">Next</button>
        </form></body></html>`,
        html,
      ),
      '/second-step': new Response(
        `<html><title>Step two</title><body>
        <form action="/session" method="post"><input type="password" name="password" />
        <button type="submit">Sign in</button></form></body></html>`,
        html,
      ),
      '/first-step-framed': new Response(
        `<html><title>Step one</title><body>
        <form action="/second-step-framed" method="get">
          <input type="email" name="who" /><button type="submit">Next</button>
        </form></body></html>`,
        html,
      ),
      '/second-step-framed': new Response(
        '<html><title>Step two</title><body><iframe src="/same-origin-frame"></iframe></body></html>',
        html,
      ),
      '/same-origin-frame': new Response(
        '<html><body><input type="password" name="pw" /></body></html>',
        html,
      ),
      '/prefilled': new Response(
        `<html><title>Prefilled</title><body>
        <form action="/session" method="post"><input type="password" value="Zq7-sample-password-41" />
        <button type="submit">Sign in</button></form></body></html>`,
        html,
      ),
      '/stays': new Response(
        `<html><title>Stays</title><body>
        <form action="/session" method="post" onsubmit="event.preventDefault(); document.title = 'Rejected'">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/vanishing': new Response(
        `<html><title>Vanishing</title><body>
        <script>
          const mark = Element.prototype.setAttribute;
          Element.prototype.setAttribute = function (name, value) {
            mark.call(this, name, value);
            if (name === 'data-nixie-fill' && value === '1') document.querySelector('button').remove();
          };
        </script>
        <form action="/session" method="post">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/drops-after-first': new Response(
        `<html><title>Drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="document.querySelector('button')?.remove()" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/drops-after-password': new Response(
        `<html><title>Drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" />
          <input type="password" name="password" oninput="document.querySelector('button')?.remove()" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/moves-after-first': new Response(
        `<html><title>Moves</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="history.pushState(null, '', '/moved')" />
          <input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/frame-drops-after-first': new Response(
        `<html><title>Frame drops</title><body>
        <form action="/session" method="post">
          <input name="user" type="text" oninput="frames[0].document.querySelector('input').remove()" />
          <button type="submit">Sign in</button>
        </form>
        <iframe src="/same-origin-frame"></iframe></body></html>`,
        html,
      ),
      '/sign-up': new Response(
        `<html><title>Join</title><body>
        <form action="/session" method="post">
          <label for="e">Email address</label><input id="e" name="email" type="email" />
          <input type="password" name="pw1" autocomplete="new-password" />
          <input type="password" name="pw2" autocomplete="new-password" />
          <button type="submit">Join</button>
        </form></body></html>`,
        html,
      ),
      '/sign-in-only': new Response(
        `<html><title>Join</title><body>
        <form action="/session" method="post">
          <input name="email" type="email" />
          <button type="submit">Join</button>
        </form></body></html>`,
        html,
      ),
      '/change-password': new Response(
        `<html><title>Change</title><body>
        <form action="/session" method="post">
          <input type="password" name="old_password" />
          <input type="password" name="new_password" />
          <input type="password" name="confirm_password" />
          <button type="submit">Change</button>
        </form></body></html>`,
        html,
      ),
      '/reset': new Response(
        `<html><title>Reset</title><body>
        <form action="/session" method="post">
          <input type="password" name="pw1" />
          <input type="password" name="pw2" />
          <button type="submit">Reset</button>
        </form></body></html>`,
        html,
      ),
      '/sets-cookie': new Response('<html><title>Cookie</title><body>cookie</body></html>', {
        headers: { ...html.headers, 'Set-Cookie': 'session=abc; Path=/' },
      }),
      '/sets-parent-cookie': new Response('<html><title>Cookie</title><body>cookie</body></html>', {
        headers: { ...html.headers, 'Set-Cookie': 'wide=abc; Domain=pages.test; Path=/' },
      }),
      '/cross': new Response(
        `<html><title>Cross</title><body>
        <form action="http://other.test:${String(otherSite.port)}/session" method="post">
          <input name="user" type="text" /><input type="password" name="password" />
          <button type="submit">Sign in</button>
        </form></body></html>`,
        html,
      ),
      '/framed': new Response(
        `<html><title>Framed</title><body>
        <form action="/session" method="post" onsubmit="event.preventDefault()"><input name="user" type="text" />
        <button type="submit">Continue</button></form>
        <iframe src="http://other.test:${String(otherSite.port)}/password-frame"></iframe>
        </body></html>`,
        html,
      ),
    },
  });

  const handle = makeBrowserHandler({
    home,
    deniedRanges: [],
    timeZone: 'UTC',
    isHeadless: true,
    gate: { scan: () => Promise.resolve(), scanText: () => Promise.resolve() },
    checkAddress: () => true,
    resolveHost: () => Promise.resolve(['127.0.0.1']),
    screen: {
      makeDriver: (state) => {
        driven.state = state;

        return makeStubDriver(state.tabs);
      },
      settleMs: 50,
    },
  });

  onTestFinished(async () => {
    await handle.stop();
    await site.stop(true);
    await otherSite.stop(true);

    await rm(home, { recursive: true, force: true });
  });

  const send = (request: ComputerRequest): Promise<ComputerReply> =>
    handle(
      request,
      () => Promise.resolve(),
      () => Promise.resolve(),
    );

  const open = async (path: string, host = 'pages.test') => {
    const url = `http://${host}:${String(site.port)}${path}`;

    const reply = await send({
      op: 'open',
      url,
      limits: {
        bodyBytes: 1_000_000,
        timeoutMs: 20_000,
        redirects: 5,
        textBytes: 20_000,
        imageBytes: 0,
      },
      deniedRanges: [],
    });

    if (reply.kind !== 'page') {
      throw new Error(`the page did not open: ${JSON.stringify(reply)}`);
    }

    const submit = /\[(?<id>E\d+) button/u.exec(reply.page.text)?.groups?.['id'] ?? 'E0';

    return { url, origin: new URL(url).origin, submit, tab: reply.tab };
  };

  const fillRequest = (page: Awaited<ReturnType<typeof open>>) => ({
    op: 'fill' as const,
    tab: page.tab,
    expectOrigin: page.origin,
    expectURL: page.url,
    fields: [
      { role: 'username' as const, value: 'nix@example.net' },
      { role: 'password' as const, value: secret },
    ],
    submit: { element: page.submit },
  });

  // each control's value, read in the tab's own frames
  const readValues = async (): Promise<string[]> => {
    await send({ op: 'takeoverBegin' });

    const frames = driven.state?.tabs.get('t1')?.page.frames() ?? [];

    const values = await Promise.all(
      frames.map((frame) =>
        frame.evaluate(`[...document.querySelectorAll('input')].map((el) => el.value).join('|')`),
      ),
    );

    return values.map(String);
  };

  return { send, open, fillRequest, posted, readValues, site, secret, driven };
}

test('it fills the username and the password, presses submit and reads the page after', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    origin: page.origin,
    filled: ['email', 'password'],
    isNavigated: true,
    hasPasswordField: false,
    report: null,
    page: { url: `${page.origin}/account`, text: expect.stringContaining('Signed in') },
  });

  expect(ctx.posted).toStrictEqual([`login=nix%40example.net&password=${ctx.secret}`]);
});

test('it reports a password field on the page after a first step', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/first-step');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    filled: ['email'],
    isNavigated: true,
    hasPasswordField: true,
  });
});

test('it reports a password field in a frame of the same origin after a first step', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/first-step-framed');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({ kind: 'filled', isNavigated: true, hasPasswordField: true });
});

test('it leaves the value of a password field without a label out of the snapshot', async () => {
  const ctx = await setupTest();

  const reply = await ctx.send({
    op: 'open',
    url: `http://pages.test:${String(ctx.site.port)}/prefilled`,
    limits: {
      bodyBytes: 1_000_000,
      timeoutMs: 20_000,
      redirects: 5,
      textBytes: 20_000,
      imageBytes: 0,
    },
    deniedRanges: [],
  });

  invariant(reply.kind === 'page', 'the page opened');

  expect(reply.page.text).not.toContain(ctx.secret.slice(0, 8));
});

test('it returns a report when the page stays after the submit', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');
  const reply = await ctx.send(ctx.fillRequest(page));

  expect(reply).toMatchObject({
    kind: 'filled',
    isNavigated: false,
    page: { title: 'Rejected' },
    report: { fields: [{ role: 'username' }, { role: 'password' }] },
  });
});

test('it never holds a value in the report of a page that stayed', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');
  const reply = await ctx.send(ctx.fillRequest(page));

  const report = reply.kind === 'filled' ? reply.report : null;

  expect(JSON.stringify(report)).not.toContain(ctx.secret);
});

test('it fills nothing when the live origin is not the expected one', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    expectOrigin: 'https://elsewhere.test',
  });

  const values = await ctx.readValues();

  expect([reply, values, ctx.posted]).toStrictEqual([
    {
      kind: 'fill-refused',
      ok: false,
      reason: 'origin_mismatch',
      origin: page.origin,
      hasFilled: false,
      report: null,
    },
    ['|'],
    [],
  ]);
});

test('it fills nothing when the live address is not the expected one', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ ...ctx.fillRequest(page), expectURL: `${page.origin}/other` });
  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'page_changed',
    ['|'],
  ]);
});

test('it fills nothing when the submit control lost its number', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ ...ctx.fillRequest(page), submit: { element: 'E99' } });
  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'stale_element',
    ['|'],
  ]);
});

test('it fills nothing when the submit control disappears after the fields were read', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/vanishing');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', false], ['|'], []]);
});

test('it fills nothing more, and says it filled, when the submit control disappears during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/drops-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], ['nix@example.net|'], []]);
});

test('it presses nothing, and says it filled, when the submit control disappears after the password was filled', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/drops-after-password');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], [`nix@example.net|${ctx.secret}`], []]);
});

test('it fills nothing more, and says it filled, when the page moves during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/moves-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['page_changed', true], ['nix@example.net|'], []]);
});

test('it fills nothing more, and says it filled, when a marked control leaves its frame during the fill', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/frame-drops-after-first');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? [reply.reason, reply.hasFilled] : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual([['stale_element', true], ['nix@example.net', ''], []]);
});

test('it fills nothing when the form posts to another origin', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/cross');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([
    reply.kind === 'fill-refused' ? reply.reason : reply.kind,
    values,
    ctx.posted,
  ]).toStrictEqual(['cross_origin_submit', ['|'], []]);
});

test('it fills nothing when the password field sits in a frame of another origin', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');
  const reply = await ctx.send(ctx.fillRequest(page));
  const values = await ctx.readValues();

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, values]).toStrictEqual([
    'no_field',
    ['', ''],
  ]);
});

test('it reports the frame of another origin as skipped', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/framed');
  const reply = await ctx.send({ op: 'inspect', tab: page.tab, kind: 'password', isDump: false });

  expect(reply).toMatchObject({
    kind: 'inspected',
    report: {
      frames: [{ isAllowed: true }, { isAllowed: false }],
      fields: [
        { role: 'username', skipped: null },
        { role: null, skipped: 'frame of another origin', type: 'password' },
      ],
    },
  });
});

test('it reads the live origin and address of a tab', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ op: 'origin', tab: page.tab });

  expect(reply).toStrictEqual({
    kind: 'origin',
    ok: true,
    origin: page.origin,
    url: page.url,
  });
});

test('it refuses a fill for a tab that is gone', async () => {
  const ctx = await setupTest();

  const reply = await ctx.send({
    op: 'fill',
    tab: 't9',
    expectOrigin: 'https://pages.test',
    expectURL: 'https://pages.test/',
    fields: [{ role: 'password', value: 'Zq7-sample-password-41' }],
    submit: { element: 'E1' },
  });

  expect(reply).toStrictEqual({
    kind: 'fill-refused',
    ok: false,
    reason: 'tab_gone',
    origin: null,
    hasFilled: false,
    report: null,
  });
});

test('it fills the email and every new-password field of a sign-up page with one password', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-up');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'username', value: 'nix@example.net' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['email', 'new_password'],
    [`email=nix%40example.net&pw1=${ctx.secret}&pw2=${ctx.secret}`],
  ]);
});

test('it refuses a sign-up with no_field when the page holds no new-password field', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/sign-in-only');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'username', value: 'nix@example.net' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'fill-refused' ? reply.reason : reply.kind, ctx.posted]).toStrictEqual([
    'no_field',
    [],
  ]);
});

test('it fills the current password and every new one on a change-password page', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/change-password');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'current_password', value: 'old-pass-9' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['current_password', 'new_password'],
    [`old_password=old-pass-9&new_password=${ctx.secret}&confirm_password=${ctx.secret}`],
  ]);
});

test('it fills the new passwords alone on a reset page that has no current-password field', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/reset');

  const reply = await ctx.send({
    ...ctx.fillRequest(page),
    fields: [
      { role: 'current_password', value: 'old-pass-9' },
      { role: 'new_password', value: ctx.secret },
    ],
  });

  expect([reply.kind === 'filled' ? reply.filled : reply.kind, ctx.posted]).toStrictEqual([
    ['new_password'],
    [`pw1=${ctx.secret}&pw2=${ctx.secret}`],
  ]);
});

test('it returns a dump whose inputs read as dots and leaves the page unchanged', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/stays');

  await ctx.send(ctx.fillRequest(page));
  await ctx.send({ op: 'takeoverBegin' });

  const live = ctx.driven.state?.tabs.get('t1')?.page;

  invariant(live, 'the tab is open');

  await live.evaluate(`(() => {
    window.__mutations = 0;
    window.__watcher = new MutationObserver((records) => { window.__mutations += records.length; });
    window.__watcher.observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
  })()`);

  const reply = await ctx.send({ op: 'inspect', tab: page.tab, kind: 'password', isDump: true });

  invariant(reply.kind === 'inspected' && reply.dump !== null, 'the guest took a dump');

  const mutations = await live.evaluate(
    `new Promise((resolve) => setTimeout(() => resolve(window.__mutations + window.__watcher.takeRecords().length), 50))`,
  );

  const files = new Map(
    reply.dump.files.map((file) => [file.name, Buffer.from(file.base64, 'base64').toString()]),
  );

  const text = [...files.entries()]
    .filter(([name]) => name !== 'screenshot.png')
    .map(([, content]) => content)
    .join('\n');

  expect([
    [...files.keys()].toSorted(),
    text.includes(ctx.secret),
    files.get('frame-0.html')?.includes('••••••••'),
    mutations,
    await ctx.readValues(),
  ]).toStrictEqual([
    [
      'console.txt',
      'frame-0.aria.txt',
      'frame-0.html',
      'page.mhtml',
      'report.json',
      'requests.txt',
      'screenshot.png',
    ],
    false,
    true,
    0,
    [`nix@example.net|${ctx.secret}`],
  ]);
});

test('it returns no dump when the request asks for none', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/login');
  const reply = await ctx.send({ op: 'inspect', tab: page.tab, kind: 'password', isDump: false });

  expect(reply).toMatchObject({ kind: 'inspected', dump: null });
});

test('it clears the cookies that an origin holds', async () => {
  const ctx = await setupTest();

  await ctx.open('/sets-cookie');
  await ctx.send({ op: 'takeoverBegin' });

  const state = ctx.driven.state;

  invariant(state, 'the browser started');

  const before = await state.context.cookies();

  const reply = await ctx.send({
    op: 'clearSite',
    origins: [`http://pages.test:${String(ctx.site.port)}`],
  });

  const after = await state.context.cookies();

  expect([before.map((cookie) => cookie.name), reply, after]).toStrictEqual([
    ['session'],
    { kind: 'cleared', ok: true },
    [],
  ]);
});

test('it clears a cookie that a parent domain holds for the origin', async () => {
  const ctx = await setupTest();

  await ctx.open('/sets-parent-cookie', 'www.pages.test');
  await ctx.send({ op: 'takeoverBegin' });

  const state = ctx.driven.state;

  invariant(state, 'the browser started');

  const before = await state.context.cookies();

  const reply = await ctx.send({
    op: 'clearSite',
    origins: [`http://www.pages.test:${String(ctx.site.port)}`],
  });

  const after = await state.context.cookies();

  expect([before.map((cookie) => cookie.name), reply, after]).toStrictEqual([
    ['wide'],
    { kind: 'cleared', ok: true },
    [],
  ]);
});
