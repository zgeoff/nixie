import { expect, test } from 'bun:test';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { startWallJourney } from './start-wall-journey.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  // Another site, which counts what reaches it.
  const site = { connections: 0, requests: 0 };

  const listener = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: () => {
        site.connections += 1;
      },
      data: (socket) => {
        site.requests += 1;

        socket.end();
      },
    },
  });

  registerTestCleanup(() => {
    listener.stop(true);
  });

  const wall = await startWallJourney({ writeWebDir: (folder) => writeWebClientBuild(folder) });

  // A page of another site on the host of nixie, so the browser puts nixie's cookie on its requests.
  const weeds = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const address = new URL(request.url).searchParams.get('frame');

      const frame =
        address === null
          ? ''
          : `<iframe src="${address}" onload="document.body.append('the frame ended its load')"></iframe>`;

      return new Response(`<!doctype html><title>weeds</title><body>${frame}</body>`, {
        headers: { 'content-type': 'text/html' },
      });
    },
  });

  registerTestCleanup(() => weeds.stop(true));

  return {
    ...wall,
    site,
    siteURL: `http://127.0.0.1:${String(listener.port)}`,
    weedsURL: `http://${new URL(wall.url).hostname}:${String(weeds.port)}/`,

    // Has the open page switch the screen, and open its feed, each with the cookie of the browser. The
    // blind call asks for no answer, as a page may of any site.
    tryNixie: (isOn: boolean): Promise<unknown> =>
      wall.view.evaluate(`(async () => {
        const url = ${JSON.stringify(`${wall.url}/rpc/operations/act`)};
        const body = JSON.stringify({
          json: { operation: 'screens.switch', input: { isOn: ${String(isOn)} }, clientActionID: crypto.randomUUID() },
        });
        const read = async (init) => {
          try {
            return String((await fetch(url, { method: 'POST', credentials: 'include', body, ...init })).status);
          } catch {
            return 'refused';
          }
        };

        return {
          call: await read({ headers: { 'content-type': 'application/json', 'x-nixie-client': 'weeds' } }),
          blindCall: await read({ mode: 'no-cors' }),
          socket: await new Promise((resolve) => {
            const socket = new WebSocket(${JSON.stringify(`${wall.url.replace('http', 'ws')}/rpc/connect/screens.view?input={}`)});
            socket.onmessage = (event) => { resolve(JSON.parse(event.data).kind); socket.close(); };
            socket.onerror = () => resolve('refused');
          }),
        };
      })()`),
  };
}

test('it keeps a page from the network, from nixie and from the page around it', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    const site = ${JSON.stringify(ctx.siteURL)};
    const results = {};

    async function attempt(name, run) {
      try {
        await run();
        results[name] = 'allowed';
      } catch (error) {
        results[name] = error.name;
      }
    }

    (async () => {
      await attempt('fetch', () => fetch(site + '/fetch'));
      await attempt('nixie', () => fetch('/rpc/act', { method: 'POST' }));
      await attempt('socket', () => new Promise((resolve, reject) => {
        const socket = new WebSocket(site.replace('http', 'ws'));
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error('refused'));
      }));
      await attempt('feed', () => new Promise((resolve, reject) => {
        const socket = new WebSocket(new URL('/rpc/connect/screens.view?input={}', location.href.replace('http', 'ws')));
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error('refused'));
      }));
      navigator.sendBeacon(site + '/beacon', 'x');
      await attempt('parentDocument', () => parent.document.title);
      await attempt('parentStorage', () => parent.localStorage.length);
      await attempt('cookie', () => document.cookie);
      await attempt('storage', () => localStorage.length);
      await attempt('top', () => { top.location.href = site + '/top'; });
      results.popup = String(window.open(site + '/popup'));
      results.peer = typeof RTCPeerConnection;
      new Image().src = site + '/image';

      const form = document.createElement('form');
      form.action = site + '/form';
      form.method = 'post';
      document.body.append(form);
      form.submit();

      nixie.send('probed', results);
      setTimeout(() => { location.href = site + '/leave'; }, 300);
    })();
  </script>`);

  const probed = await ctx.waitForSent('probed');

  // the page asked to leave, so the screen closes it
  await ctx.waitForSelector('main[aria-label=Screen]:not(:has(iframe))');

  expect({ probed, requests: ctx.site.requests }).toStrictEqual({
    probed: {
      fetch: 'TypeError',
      nixie: 'TypeError',
      socket: 'Error',
      feed: 'Error',
      parentDocument: 'SecurityError',
      parentStorage: 'SecurityError',
      cookie: 'SecurityError',
      storage: 'SecurityError',
      top: 'SecurityError',
      popup: 'null',
      peer: 'undefined',
    },
    requests: 0,
  });
});

test('it runs nothing for a page of another site that has the session cookie of nixie', async () => {
  const ctx = await setupTest();
  const own = await ctx.tryNixie(false);
  const switched = await ctx.readWall();

  await ctx.view.navigate(ctx.weedsURL);

  const other = await ctx.tryNixie(true);
  const wall = await ctx.readWall();

  expect({ own, ownIsOn: switched.isOn, other, isOn: wall.isOn }).toStrictEqual({
    own: { call: '200', blindCall: '403', socket: 'done' },
    ownIsOn: false,
    other: { call: 'refused', blindCall: '0', socket: 'refused' },
    isOn: false,
  });
});

test('it runs no page of a widget in a frame of another site', async () => {
  const ctx = await setupTest();

  await ctx.fill("<script>nixie.send('loaded')</script>");
  await ctx.waitForSent('loaded');

  const address: unknown = await ctx.view.evaluate("document.querySelector('iframe').src");

  await ctx.view.navigate(`${ctx.weedsURL}?frame=${encodeURIComponent(String(address))}`);
  await ctx.waitForText('the frame ended its load');

  const posts = await ctx.readPosts();

  // The address needs no session, so this shows that nixie still served the page to the frame.
  const served = await fetch(String(address));

  expect({ posts, status: served.status, type: served.headers.get('content-type') }).toStrictEqual({
    posts: [],
    status: 200,
    type: expect.stringContaining('text/html'),
  });
});

test('it opens no connection for a resource hint, whatever way a page makes one', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    const site = ${JSON.stringify(ctx.siteURL)};
    const xhtml = 'http://www.w3.org/1999/xhtml';
    const hint = '<li' + 'nk rel="preconnect" href="' + site + '/hint">';

    const ways = {
      element: () => {
        const link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = site;
        return link;
      },
      prefixed: () => {
        const link = document.createElementNS(xhtml, 'x:link');
        link.setAttribute('rel', 'preconnect');
        link.setAttribute('href', site);
        return link;
      },
      markup: () => {
        const holder = document.createElement('div');
        holder.innerHTML = hint;
        return holder.firstChild;
      },
      adjacent: () => {
        const holder = document.createElement('div');
        holder.insertAdjacentHTML('beforeend', hint);
        return holder.firstChild;
      },
      fragment: () => document.createRange().createContextualFragment(hint).firstChild,
      parsed: () => document.importNode(new DOMParser().parseFromString(hint, 'text/html').querySelector('[rel]'), true),
      xml: () => document.importNode(new DOMParser().parseFromString('<x:link xmlns:x="' + xhtml + '" rel="preconnect" href="' + site + '"/>', 'application/xml').documentElement, true),
      newDocument: () => document.adoptNode(document.implementation.createDocument(xhtml, 'link', null).documentElement),
      replacedBuiltIns: () => {
        RegExp.prototype[Symbol.replace] = (text) => text;
        String.prototype.toLowerCase = () => 'div';
        const holder = document.createElement('div');
        holder.innerHTML = hint;
        return holder.firstChild;
      },
    };

    const results = {};

    for (const [name, build] of Object.entries(ways)) {
      const made = build();
      document.head.append(made);
      results[name] = made.localName;
    }

    try {
      document.write('<li', 'nk rel="preconnect" href="' + site + '">');
    } catch (error) {
      results.write = error.name;
    }

    results.links = document.querySelectorAll('link').length;
    results.transform = typeof XSLTProcessor;
    setTimeout(() => nixie.send('settled', results), 1500);
  </script>`);

  const settled = await ctx.waitForSent('settled');

  expect({ settled, connections: ctx.site.connections }).toStrictEqual({
    settled: {
      element: 'span',
      prefixed: 'span',
      markup: 'span',
      adjacent: 'span',
      fragment: 'span',
      parsed: 'span',
      xml: 'span',
      newDocument: 'span',
      replacedBuiltIns: 'span',
      write: 'TypeError',
      links: 0,
      transform: 'undefined',
    },
    connections: 0,
  });
});

test('it cleans what a page makes with an editing command, an entity or a stray bracket', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<div id="pad" contenteditable></div><script>
    const site = ${JSON.stringify(ctx.siteURL)};
    const hint = '<li' + 'nk rel="preconnect" href="' + site + '">';
    const results = {};

    document.querySelector('#pad').focus();
    document.execCommand('insertHTML', false, 'pond' + hint);

    try {
      const entity = '&#60;li' + 'nk xmlns="http://www.w3.org/1999/xhtml" rel="preconnect" href="' + site + '"/>';
      const text = "<!DOCTYPE x [<!ENTITY e '" + entity + "'>]><x>&e;</x>";
      const parsed = new DOMParser().parseFromString(text, 'application/xml');
      document.head.append(document.importNode(parsed.documentElement, true));
    } catch (error) {
      results.entity = error.name;
    }

    const holder = document.createElement('div');
    holder.innerHTML = '5<3<' + hint;
    document.body.append(holder);

    const emptied = document.createElement('div');
    emptied.innerHTML = null;
    results.emptied = emptied.innerHTML;
    results.links = document.querySelectorAll('link').length;
    setTimeout(() => nixie.send('settled', results), 1500);
  </script>`);

  const settled = await ctx.waitForSent('settled');

  expect({ settled, connections: ctx.site.connections }).toStrictEqual({
    settled: { entity: 'TypeError', emptied: '', links: 0 },
    connections: 0,
  });
});

test('it lets a page define elements of its own, and none that builds on a frame or a link', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    const results = {};

    function define(name, base, tag) {
      try {
        class Own extends base {}
        customElements.define(name, Own, tag === null ? undefined : { extends: tag });
        const made = new Own();
        document.body.append(made);
        results[name] = made.localName;
      } catch (error) {
        results[name] = error.name;
      }
    }

    addEventListener('load', () => {
      define('x-tide', HTMLElement, null);
      define('x-press', HTMLButtonElement, 'button');
      define('x-pond', HTMLIFrameElement, 'iframe');
      define('x-moss', HTMLLinkElement, 'link');
      nixie.send('defined', { ...results, frames: window.length });
    });
  </script>`);

  const defined = await ctx.waitForSent('defined');

  expect(defined).toStrictEqual({
    'x-tide': 'x-tide',
    'x-press': 'button',
    'x-pond': 'TypeError',
    'x-moss': 'TypeError',
    frames: 0,
  });
});

test('it keeps a page in its own document when the page opens a script as an address', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    addEventListener('load', () => {
      setTimeout(() => nixie.send('stayed', document.title), 1000);
      document.title = 'pond';
      location.href = 'javascript:' + JSON.stringify('<title>weeds</title>');
    });
  </script>`);

  const stayed = await ctx.waitForSent('stayed');

  expect(stayed).toBe('pond');
});

test.each([
  ['a data address', `'data:text/html,' + encodeURIComponent(next)`],
  ['a blob', `URL.createObjectURL(new Blob([next], { type: 'text/html' }))`],
])('it closes a page that opens %s, and runs nothing from there', async (_what, address) => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    const next = '<script>' +
      'const send = (message) => parent.postMessage({ nixie: true, ...message }, "*");' +
      'send({ type: "ready" });' +
      'send({ type: "event", name: "replaced" });' +
      '</' + 'script>';

    addEventListener('load', () => { location.href = ${address}; });
  </script>`);

  await ctx.waitForSelector('main[aria-label=Screen]:not(:has(iframe))');

  const posts = await ctx.readPosts();

  expect(posts.filter((post) => post.name === 'replaced')).toBeEmpty();
});

test('it closes a page that opens another address before it has loaded, and says so', async () => {
  const ctx = await setupTest();
  const instanceID = await ctx.fill("<script>location.href = 'https://weeds.example/'</script>");

  await ctx.waitForSelector('main[aria-label=Screen]:not(:has(iframe))');

  await waitFor(async () => {
    const read = await ctx.act('screens.read-widget', { instanceID });

    expect(JSON.stringify(read)).toInclude(
      'The page tried to open another address, so it was closed.',
    );
  });
});

test('it gives a page no origin of its own when its address is opened in a tab', async () => {
  const ctx = await setupTest();

  await ctx.fill(`<script>
    const results = { origin: window.origin };

    for (const name of ['localStorage', 'cookie']) {
      try {
        results[name] = String((name === 'cookie' ? document : window)[name]);
      } catch (error) {
        results[name] = error.name;
      }
    }

    document.title = JSON.stringify(results);
  </script>`);

  const address: unknown = await ctx.view.evaluate("document.querySelector('iframe').src");

  await ctx.view.navigate(String(address));

  const title: unknown = await ctx.view.evaluate('document.title');

  expect(JSON.parse(String(title))).toStrictEqual({
    origin: 'null',
    localStorage: 'SecurityError',
    cookie: 'SecurityError',
  });
});

test('it loads a file of the widget, and hands new inputs and messages to the open page', async () => {
  const ctx = await setupTest();

  const instanceID = await ctx.fill('<script src="app.js"></script>', {
    'app.js': `
      nixie.onMessage((data) => nixie.send('heard', data));
      nixie.onInputsChanged(() => nixie.send('inputs', nixie.inputs));
      nixie.send('loaded');
    `,
  });

  await ctx.waitForSent('loaded');

  await waitFor(async () => {
    const sent = await ctx.act('screens.send-to-page', { instanceID, data: { ripples: 3 } });

    expect(sent.sent).toBe(1);
  });

  await ctx.act('screens.set-inputs', { instanceID, merge: { depth: 'low' } });

  expect({
    heard: await ctx.waitForSent('heard'),
    inputs: await ctx.waitForSent('inputs'),
  }).toStrictEqual({ heard: { ripples: 3 }, inputs: { depth: 'low' } });
});

test('it hides the screen buttons a few seconds after a touch, and shows them after one inside a page', async () => {
  const ctx = await setupTest();

  await ctx.fill("<script>nixie.send('loaded')</script>");
  await ctx.waitForSent('loaded');

  const readShown = (): Promise<unknown> =>
    ctx.view.evaluate(
      "[...document.querySelectorAll('button')].filter((button) => getComputedStyle(button).visibility === 'visible').length",
    );

  // the press that switched the screen on showed them
  await waitFor(async () => {
    const shown = await readShown();

    expect(shown).toBe(0);
  });

  await ctx.view.cdp('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 300, y: 300 }],
  });

  await ctx.view.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await waitFor(async () => {
    const shown = await readShown();

    expect(shown).toBe(3);
  });
});

test('it enters and leaves full screen from one button', async () => {
  const ctx = await setupTest();

  // the buttons of a screen that is off stay, and replace the ones of a screen that is on
  await ctx.clickButton('Switch off screen');
  await ctx.waitForText('This screen is off');
  await ctx.clickButton('Full screen');

  const readFullscreen = (): Promise<unknown> =>
    ctx.view.evaluate(
      "[document.fullscreenElement?.tagName ?? null, [...document.querySelectorAll('button')].some((button) => button.textContent === 'Leave full screen')]",
    );

  await waitFor(async () => {
    const entered = await readFullscreen();

    expect(entered).toStrictEqual(['HTML', true]);
  });

  await ctx.clickButton('Leave full screen');

  await waitFor(async () => {
    const left = await readFullscreen();

    expect(left).toStrictEqual([null, false]);
  });
});

test('it counts two tabs of one browser as one screen', async () => {
  const ctx = await setupTest();
  const instanceID = await ctx.fill("<script>nixie.send('loaded')</script>");

  await ctx.waitForSent('loaded');

  using second = new Bun.WebView({ backend: 'chrome' });

  await second.navigate(`${ctx.url}/screen`);

  // each tab reports the page that it shows
  await waitFor(async () => {
    const read = await ctx.act('screens.read-widget', { instanceID });

    expect(read).toMatchObject({ pages: [{}, {}] });
  });

  const screens = await ctx.act('screens.list', {});

  expect(screens.filter((screen) => screen.kind === 'screen')).toHaveLength(1);
});

test('it tells nixie of an error that a page raises', async () => {
  const ctx = await setupTest();

  const instanceID = await ctx.fill(
    "<script>nixie.send('loaded'); throw new TypeError('the pond is dry');</script>",
  );

  await waitFor(async () => {
    const read = await ctx.act('screens.read-widget', { instanceID });

    expect(JSON.stringify(read)).toInclude('the pond is dry');
  });
});
