import { expect, onTestFinished, test } from 'bun:test';
import { sessionCookieName } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openBrowserPage } from './open-browser-page.ts';

function setupTest() {
  const site = {
    // Serves html at every path but /worker.js, which answers an empty service worker.
    serve: (html: string) => {
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: (request) =>
          new URL(request.url).pathname === '/worker.js'
            ? new Response('', { headers: { 'content-type': 'text/javascript' } })
            : new Response(html, { headers: { 'content-type': 'text/html' } }),
      });

      registerTestCleanup(() => server.stop(true));

      return server;
    },
    openOn: async (origin: string) => {
      const page = await openBrowserPage(origin, () => Promise.resolve('unused-code'));

      await page.view.navigate(origin);

      return page;
    },
  };

  return {
    ...site,
    openPage: (html: string) => site.openOn(site.serve(html).url.origin),
  };
}

test('it releases the Chrome tab when the test ends', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage('<p>Garden</p>');

  const view = new WeakRef(page.view);

  onTestFinished(async () => {
    await waitFor(() => {
      Bun.gc(true);

      expect(view.deref() === undefined).toBe(true);
    });
  });

  expect(view.deref()).toBeDefined();
});

test('it leaves nothing in the storage of its site for a later test that gets the same port', async () => {
  const ctx = setupTest();
  const server = ctx.serve('<p>Garden</p>');

  // Registered before the page opens, so it runs after the page's own cleanups, while the server
  // still answers, as a tab of the next test on this port would.
  registerTestCleanup(async () => {
    const later = new Bun.WebView({ backend: 'chrome', width: 400, height: 300 });

    try {
      await later.navigate('about:blank');
      await later.navigate(server.url.origin);

      const left: unknown = await later.evaluate(`(async () => ({
        local: localStorage.getItem('seed'),
        databases: (await indexedDB.databases()).map((database) => database.name),
        caches: await caches.keys(),
        workers: (await navigator.serviceWorker.getRegistrations()).length,
      }))()`);

      const stored = await later.cdp<{ cookies: { name: string }[] }>('Network.getCookies', {
        urls: [server.url.origin],
      });

      expect({ left, cookies: stored.cookies.map((cookie) => cookie.name) }).toStrictEqual({
        left: { local: null, databases: [], caches: [], workers: 0 },
        cookies: [],
      });
    } finally {
      later.close();
    }
  });

  const page = await ctx.openOn(server.url.origin);
  const other = await ctx.openOn(server.url.origin);

  const set = await page.view.cdp<{ success: boolean }>('Network.setCookie', {
    name: sessionCookieName,
    value: 'garden-session',
    url: server.url.origin,
    httpOnly: true,
    secure: true,
    expires: Math.floor(Date.now() / 1000) + 3600,
  });

  invariant(set.success, 'the page has a session cookie to clear');

  page.view.close();

  const active = await other.view.cdp<{ cookies: { name: string }[] }>('Network.getCookies', {
    urls: [server.url.origin],
  });

  invariant(
    active.cookies.some((cookie) => cookie.name === sessionCookieName),
    'the other tab still has its session',
  );

  await other.view.evaluate(`(async () => {
    localStorage.setItem('seed', 'peas');
    await new Promise((resolve, reject) => {
      const opening = indexedDB.open('shed');
      opening.onsuccess = () => { opening.result.close(); resolve(null); };
      opening.onerror = () => { reject(opening.error); };
    });
    await (await caches.open('shed')).put('/seed', new Response('peas'));
    await navigator.serviceWorker.register('/worker.js');
  })()`);
});

test('it clicks a button by its label as a person does and waits for the text it adds', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"document.body.append(event.isTrusted ? 'Sown by hand' : 'Sown by script')\">Sow</button>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown by');

  expect(shown).toInclude('SowSown by hand');
});

test('it clicks a button that the page pushes out of view once the button is found', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"document.body.append('Sown')\">Sow</button><script>new MutationObserver(() => { if (document.querySelector('[data-late]') === null) { const late = document.createElement('div'); late.dataset.late = ''; late.style.height = '3000px'; document.body.prepend(late); } }).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-clicked-by-test'] })</script>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown');

  expect(shown.match(/Sown/gu)).toHaveLength(1);
});

test('it opens a summary that a scrolled panel holds above its view', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<main style='height: 300px; overflow: auto'><details><summary>Connect an account</summary><p>Sunroom</p></details><div style='height: 3000px'></div></main><script>document.querySelector('main').scrollTop = 2000</script>",
  );

  await page.openSummary('Connect an account');

  const isOpen: unknown = await page.view.evaluate("document.querySelector('details').open");

  expect(isOpen).toStrictEqual(true);
});

test('it opens a summary that the page draws anew as the press begins', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<details><summary>Connect an account</summary><p>Sunroom</p></details><script>document.addEventListener('mousedown', () => { globalThis.isDrawnAnew = true; document.querySelector('details').replaceWith(document.createRange().createContextualFragment('<details><summary>Connect an account</summary><p>Sunroom</p></details>')); }, { once: true, capture: true })</script>",
  );

  await page.openSummary('Connect an account');

  const shown: unknown = await page.view.evaluate(
    "[globalThis.isDrawnAnew, document.querySelector('details').open]",
  );

  expect(shown).toStrictEqual([true, true]);
});

test('it presses a summary again when the page keeps its first press from opening it', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<details><summary>Connect an account</summary><p>Sunroom</p></details><script>globalThis.presses = 0; document.querySelector('summary').addEventListener('click', (event) => { globalThis.presses += 1; if (globalThis.presses === 1) event.preventDefault(); })</script>",
  );

  await page.openSummary('Connect an account');

  const shown: unknown = await page.view.evaluate(
    "[globalThis.presses, document.querySelector('details').open]",
  );

  expect(shown).toStrictEqual([2, true]);
});

test('it leaves a summary that is already open as it is, with no press', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<details open><summary>Connect an account</summary><p>Sunroom</p></details><script>globalThis.presses = 0; document.querySelector('summary').addEventListener('click', () => { globalThis.presses += 1; })</script>",
  );

  await page.openSummary('Connect an account');

  const shown: unknown = await page.view.evaluate(
    "[globalThis.presses, document.querySelector('details').open]",
  );

  expect(shown).toStrictEqual([0, true]);
});

test('it clicks again when the page moves the button from under the pointer', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"document.body.append('Sown')\">Sow</button><script>document.querySelector('button').addEventListener('mousedown', () => { const late = document.createElement('div'); late.style.height = '3000px'; document.body.prepend(late); }, { once: true })</script>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown');

  expect(shown.match(/Sown/gu)).toHaveLength(1);
});

test('it waits for a button that is off to turn on before it clicks', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button disabled onclick=\"document.body.append('Sown')\">Sow</button><script>let marks = 0; const button = document.querySelector('button'); new MutationObserver(() => { marks += 1; button.disabled = marks < 2; }).observe(button, { attributes: true, attributeFilter: ['data-clicked-by-test'] })</script>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown');

  expect(shown.match(/Sown/gu)).toHaveLength(1);
});

test('it leaves no click listener on the page after a button that never turns on', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button disabled>Sow</button><script>globalThis.clickListeners = new Set(); globalThis.clickListenerAdds = 0; const add = globalThis.addEventListener.bind(globalThis); const remove = globalThis.removeEventListener.bind(globalThis); globalThis.addEventListener = (type, listener, options) => { if (type === 'click') { globalThis.clickListenerAdds += 1; globalThis.clickListeners.add(listener); } add(type, listener, options); }; globalThis.removeEventListener = (type, listener, options) => { if (type === 'click') globalThis.clickListeners.delete(listener); remove(type, listener, options); }</script>",
  );

  const clicked = await toSettledResult(page.clickButton('Sow', 400));
  const heldCount = await page.view.evaluate<number>('globalThis.clickListeners.size');
  const addedCount = await page.view.evaluate<number>('globalThis.clickListenerAdds');

  expect({ status: clicked.status, heldCount, addedListener: addedCount > 0 }).toStrictEqual({
    status: 'rejected',
    heldCount: 0,
    addedListener: true,
  });
});

test('it clicks once a button that turns on late and leaves for a page with a button of the same label', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"if (location.search === '') { globalThis.isLeaving = true; location.search = '?next'; } else { document.body.append('Sown'); }\">Sow</button><script>const button = document.querySelector('button'); if (location.search === '') { let marks = 0; button.disabled = true; new MutationObserver(() => { marks += 1; button.disabled = marks < 2; }).observe(button, { attributes: true, attributeFilter: ['data-clicked-by-test'] }); }</script>",
  );

  const view = page.view;
  const click = view.click.bind(view);

  // A click that leaves returns once the next page has loaded, so the helper reads what it left.
  view.click = async (
    selector: number | string,
    options?: number | Bun.WebView.ClickSelectorOptions,
  ): Promise<void> => {
    invariant(typeof selector === 'string' && typeof options !== 'number');

    await click(selector, options);

    await waitFor(async () => {
      const isSettled: unknown = await view.evaluate(
        "location.search === '?next' ? document.readyState === 'complete' : globalThis.isLeaving !== true",
      );

      expect(isSettled).toBe(true);
    });
  };

  await page.clickButton('Sow');

  const shown = await view.evaluate<{ search: string; text: string }>(
    '({ search: location.search, text: document.body.innerText })',
  );

  expect(shown).toStrictEqual({ search: '?next', text: 'Sow' });
});

test('it clicks once a button whose own handler stops the click from going further', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button>Sow</button><script>document.querySelector('button').addEventListener('click', (event) => { event.stopImmediatePropagation(); document.body.append('Sown'); }, { capture: true })</script>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown');

  expect(shown.match(/Sown/gu)).toHaveLength(1);
});

test('it clicks by hand again when the page clicks the button by script and moves it', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"document.body.append(event.isTrusted ? 'Sown by hand' : 'Sown by script')\">Sow</button><script>const button = document.querySelector('button'); button.addEventListener('mousedown', () => { const late = document.createElement('div'); late.style.height = '3000px'; document.body.prepend(late); button.click(); }, { once: true })</script>",
  );

  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown by hand');

  expect(shown.match(/Sown by hand/gu)).toHaveLength(1);
});

test('it takes the page off screen and back, and says whether a button could be pressed meanwhile', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button disabled>Sow</button><script>const seen = []; document.addEventListener('visibilitychange', () => { seen.push(document.visibilityState); })</script>",
  );

  await page.watchPressable('Sow');
  await page.hide();
  await page.show();

  const whileOff = await page.readPressable();

  await page.view.evaluate("document.querySelector('button').disabled = false");

  const onceOn = await page.readPressable();
  const seen: unknown = await page.view.evaluate('seen');

  expect({ whileOff, onceOn, seen }).toStrictEqual({
    whileOff: false,
    onceOn: true,
    seen: ['hidden', 'visible'],
  });
});

test('it loses each request that names an operation, and waits for a button that turns on', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button disabled>Sow</button><script>const sow = (body) => fetch('/', { method: 'POST', body }).then(() => { document.querySelector('button').disabled = false; return 'answered'; }, () => 'lost')</script>",
  );

  await page.failRequests('beds.status');

  const status: unknown = await page.view.evaluate("sow('beds.status')");
  const list: unknown = await page.view.evaluate("sow('beds.list')");

  await page.waitForButton('Sow');

  expect({ status, list }).toStrictEqual({ status: 'lost', list: 'answered' });
});

test('it pastes what it cut as a paste, and picks a file in a file field', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<textarea></textarea><input type=file><script>const seen = []; document.querySelector('textarea').addEventListener('beforeinput', (event) => { seen.push(event.inputType); }); document.querySelector('input').addEventListener('change', (event) => { seen.push(event.target.files[0].name); })</script>",
  );

  await page.view.click('textarea');
  await page.view.type('Plum');
  await page.pressEditKeys('selectAll');
  await page.pressEditKeys('cut');
  await page.pressEditKeys('paste');
  await page.updateFileField('input', import.meta.path);

  const seen: unknown = await page.view.evaluate('seen');

  expect(seen).toIncludeAllMembers([
    'deleteByCut',
    'insertFromPaste',
    'open-browser-page.browser.test.ts',
  ]);
});

test('#clickTickBox ticks the box beside the words you name', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    '<label><input type="checkbox" id="soil"><span>Soil notes</span></label><label><input type="checkbox" id="rain"><span>Rain notes</span></label>',
  );

  await page.clickTickBox('Rain notes');

  const ticked: unknown = await page.view.evaluate(
    "[...document.querySelectorAll('input:checked')].map((input) => input.id).join()",
  );

  expect(ticked).toBe('rain');
});
