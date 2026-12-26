import { expect, onTestFinished, test } from 'bun:test';
import { openBrowserPage } from './open-browser-page.ts';

test('it clicks a button by its label as a person does and waits for the text it adds', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        "<button onclick=\"document.body.append(event.isTrusted ? 'Sown by hand' : 'Sown by script')\">Sow</button>",
        {
          headers: { 'content-type': 'text/html' },
        },
      ),
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

  await page.view.navigate(server.url.origin);
  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown by');

  expect(shown).toInclude('SowSown by hand');
});

test('it takes the page off screen and back, and says whether a button could be pressed meanwhile', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        "<button disabled>Sow</button><script>const seen = []; document.addEventListener('visibilitychange', () => { seen.push(document.visibilityState); })</script>",
        { headers: { 'content-type': 'text/html' } },
      ),
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

  await page.view.navigate(server.url.origin);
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
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        "<button disabled>Sow</button><script>const sow = (body) => fetch('/', { method: 'POST', body }).then(() => { document.querySelector('button').disabled = false; return 'answered'; }, () => 'lost')</script>",
        { headers: { 'content-type': 'text/html' } },
      ),
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

  await page.view.navigate(server.url.origin);
  await page.failRequests('beds.status');

  const status: unknown = await page.view.evaluate("sow('beds.status')");
  const list: unknown = await page.view.evaluate("sow('beds.list')");

  await page.waitForButton('Sow');

  expect({ status, list }).toStrictEqual({ status: 'lost', list: 'answered' });
});

test('it pastes what it cut as a paste, and picks a file in a file field', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        "<textarea></textarea><input type=file><script>const seen = []; document.querySelector('textarea').addEventListener('beforeinput', (event) => { seen.push(event.inputType); }); document.querySelector('input').addEventListener('change', (event) => { seen.push(event.target.files[0].name); })</script>",
        { headers: { 'content-type': 'text/html' } },
      ),
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

  await page.view.navigate(server.url.origin);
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
