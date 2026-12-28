import { expect, onTestFinished, test } from 'bun:test';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { openBrowserPage } from './open-browser-page.ts';

function setupTest() {
  return {
    openPage: async (html: string) => {
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () => new Response(html, { headers: { 'content-type': 'text/html' } }),
      });

      registerTestCleanup(() => server.stop(true));

      const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

      await page.view.navigate(server.url.origin);

      return page;
    },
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

test('it clicks once a button that leaves for a page with a button of the same label', async () => {
  const ctx = setupTest();

  const page = await ctx.openPage(
    "<button onclick=\"if (location.search === '') { location.search = '?next'; } else { document.body.append('Sown'); }\">Sow</button>",
  );

  await page.clickButton('Sow');

  await waitFor(async () => {
    const isLeft: unknown = await page.view.evaluate(
      "location.search === '?next' && document.readyState === 'complete'",
    );

    expect(isLeft).toBe(true);
  });

  const shown = await page.view.evaluate<string>('document.body.innerText');

  expect(shown).toBe('Sow');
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
