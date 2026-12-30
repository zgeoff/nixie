import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ignoreRejection } from '@zgeoff/std';
import { startTestDesk } from '../test-utils/start-test-desk.ts';

function setupTest(firstTab = 1) {
  return startTestDesk(
    {
      '/': '<title>Seeds</title><h1>Seeds for spring</h1><button onclick="document.title=\'Pressed\'" style="position: fixed; inset: 100px">Press</button>',
      '/tools': '<title>Tools</title><h1>Tools</h1>',
      '/list': '<a id="get" href="/list.txt" download>Get the list</a>',
      '/list.txt': () =>
        new Response('sow: north bed', {
          headers: { 'Content-Disposition': 'attachment; filename="list.txt"' },
        }),
      '/order': (_request, port) =>
        new Response(
          `<!doctype html><title>Order</title><p>Order 41</p><script>window.kept = 1</script><input name="note" value="from the server"><textarea>old words</textarea><iframe src="https://pay.example:${String(port)}/receipt"></iframe>`,
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        ),
      '/receipt': '<p>Paid in full</p><input value="4242">',
      '/shadow':
        '<!doctype html><title>Sign in</title><sign-in><template shadowrootmode="open"><label>Card number</label><input value="4242"><script>window.kept = 1</script><inner-part><template shadowrootmode="open"><p>Forgot it?</p><iframe src="/tools"></iframe></template></inner-part></template></sign-in>',
      '/notes': '<h1>Notes</h1><div contenteditable>draft</div>',
      '/account': '<input type="password" aria-label="Password">',
    },
    firstTab,
  );
}

test('it reads the settled receipt even when the check ended before the first probe', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/receipt');

  const reply = await ctx.ask({
    kind: 'read-landing',
    tab: 't1',
    page: page.page,
    paymentOrigins: [],
    receiptOrigin: ctx.shop,
    timeLimitMs: 1000,
  });

  expect(reply).toMatchObject({
    kind: 'landing',
    bankCheck: 'none',
    text: expect.stringContaining('Paid in full'),
  });
});

test('it takes the picture of the desktop and names the window in front', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const reply = await ctx.ask({ kind: 'screen' });

  expect(reply).toMatchObject({
    kind: 'screen',
    picture: { base64: expect.stringMatching(/^\/9j\//u), width: 1280, height: 800 },
    front: { kind: 'browser', tab: 't1', page: 1, address: `${ctx.shop}/`, title: 'Seeds' },
  });
});

test('it names the site of every page and frame that the picture of the desktop shows', async () => {
  const ctx = await setupTest();

  await ctx.open('/tools');
  await ctx.open('/order');

  const reply = await ctx.ask({ kind: 'screen' });

  expect(reply).toMatchObject({
    kind: 'screen',
    shown: [ctx.shop, `https://pay.example:${String(ctx.site.port)}`],
  });
});

test('it names the site of a tab behind the one in front, whose title the browser window shows', async () => {
  const ctx = await setupTest();

  await ctx.ask({
    kind: 'open',
    url: `https://reef.example:${String(ctx.site.port)}/order`,
    withPicture: false,
  });

  await ctx.open('/tools');

  const reply = await ctx.ask({ kind: 'screen' });

  expect(reply).toMatchObject({
    shown: [`https://reef.example:${String(ctx.site.port)}`, ctx.shop],
  });
});

test('it names at a hand-back the sites that the words in front come from', async () => {
  const ctx = await setupTest();

  await ctx.open('/order');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({
    kind: 'handed-back',
    text: expect.stringContaining('Paid in full'),
    frames: [ctx.shop, `https://pay.example:${String(ctx.site.port)}`],
  });
});

test('it clicks the point and returns the picture with the window in front', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.ask({
    kind: 'screen-click',
    x: 600,
    y: 400,
    button: 'left',
    expect: { kind: 'browser', tab: 't1', page: 1, address: page.address },
  });

  expect(reply).toMatchObject({ kind: 'screen', front: { kind: 'browser', title: 'Pressed' } });
});

test('it acts on nothing once the page in front is another than the act was decided on', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.open('/tools');

  const reply = await ctx.ask({
    kind: 'screen-click',
    x: 600,
    y: 400,
    button: 'left',
    expect: { kind: 'browser', tab: 't1', page: 1, address: page.address },
  });

  expect(reply).toMatchObject({
    kind: 'stopped',
    reason: 'moved',
    mayHaveActed: false,
    front: { kind: 'browser', tab: 't2' },
  });
});

test('it refuses keys that are not one chord', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.ask({
    kind: 'screen-type',
    typed: { kind: 'keys', keys: 'ctrl+a then b' },
    expect: { kind: 'browser', tab: 't1', page: 1, address: page.address },
  });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'unknown-keys', mayHaveActed: false });
});

test('it saves a download among the files, in the place of an earlier one of its name', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/list');

  const [link] = page.controls;

  const download = {
    kind: 'download',
    tab: 't1',
    page: page.page,
    control: link?.control ?? '',
    expect: {
      role: link?.role ?? '',
      name: link?.name ?? '',
      address: link?.address ?? null,
      isPlainLink: link?.isPlainLink ?? false,
      frame: page.address,
      pageAddress: page.address,
    },
    maxBytes: 1000,
  } as const;

  const first = await ctx.ask(download);
  const second = await ctx.ask(download);

  await writeFile(join(ctx.files, 'downloads/list.txt'), 'keep this list');

  const denied = await ctx.desk.answer(download, {
    signal: new AbortController().signal,
    openFill: () => Promise.resolve(null),
    checkDownload: () => Promise.resolve(false),
  });

  const saved = await readFile(join(ctx.files, 'downloads/list.txt'), 'utf8');

  expect(denied.kind).toBe('stopped');

  expect([first, second]).toMatchObject([
    { kind: 'downloaded', path: 'downloads/list.txt', bytes: 14 },
    { kind: 'downloaded', path: 'downloads/list.txt', bytes: 14 },
  ]);

  expect(saved).toBe('keep this list');
});

test('it answers gone for a tab when no browser runs, and starts none', async () => {
  const ctx = await setupTest();
  const reply = await ctx.ask({ kind: 'read', tab: 't1', withPicture: false });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'gone' });
  expect(ctx.listPages()).toStrictEqual([]);
});

test('it starts another browser after one ended, and gives no tab an earlier name', async () => {
  const ctx = await setupTest();

  await ctx.open('/');
  await ctx.listPages()[0]?.context().close();

  const lost = await ctx.ask({ kind: 'read', tab: 't1', withPicture: false });
  const page = await ctx.open('/tools');

  expect(lost).toMatchObject({ kind: 'stopped', reason: 'gone' });
  expect(page.tab).toBe('t2');
});

test('it counts its tabs up from the number that nixie gives, over a restart of the browser', async () => {
  const ctx = await setupTest(7);
  const first = await ctx.open('/');
  const second = await ctx.open('/tools');

  await ctx.listPages()[0]?.context().close();

  const third = await ctx.open('/');

  expect([first.tab, second.tab, third.tab]).toStrictEqual(['t7', 't8', 't9']);
});

test('it hands back each site once, with the tabs and the text of the page in front', async () => {
  const ctx = await setupTest();

  await ctx.open('/');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });

  const other = `https://shed.example:${String(ctx.site.port)}`;

  await ctx.listPages()[0]?.goto(`${other}/tools`);
  await ctx.listPages()[0]?.goto(`${ctx.shop}/`);
  await ctx.listPages()[0]?.goto(`${other}/tools`);

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({
    kind: 'handed-back',
    origins: [ctx.shop, other],
    tabs: [{ tab: 't1', origin: other }],
    hasRestarted: false,
    front: { kind: 'browser', tab: 't1' },
    text: 'Tools',
  });
});

test('it leaves out of a hand-back the words that a person can edit', async () => {
  const ctx = await setupTest();

  await ctx.open('/notes');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });
  await ctx.listPages()[0]?.fill('[contenteditable]', 'my own words');

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({ kind: 'handed-back', text: 'Notes' });
});

test('it says at a hand-back that the browser ended meanwhile', async () => {
  const ctx = await setupTest();

  await ctx.open('/');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });
  await ctx.listPages()[0]?.context().close();

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({ kind: 'handed-back', hasRestarted: true });
});

test('it clears the cookies and the storage of a site, a parent domain included, and no other', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const context = ctx.listPages()[0]?.context();
  const other = `https://shed.example:${String(ctx.site.port)}`;

  await ctx.listPages()[0]?.evaluate("localStorage.setItem('cart', 'full')");

  await context?.addCookies([
    { name: 'own', value: '1', url: ctx.shop },
    { name: 'parent', value: '1', domain: '.shop.example', path: '/' },
    { name: 'other', value: '1', url: other },
    { name: 'near', value: '1', domain: '.workshop.example', path: '/' },
  ]);

  const reply = await ctx.ask({ kind: 'clear-sites', origins: [ctx.shop.toUpperCase()] });
  const cookies = await context?.cookies();
  const stored = await ctx.listPages()[0]?.evaluate("localStorage.getItem('cart')");

  expect(reply).toStrictEqual({ kind: 'done' });
  expect(cookies?.map((cookie) => cookie.name).toSorted()).toStrictEqual(['near', 'other']);
  expect(stored).toBeNull();
});

test('it saves a page with its frames, and with no script and no value of an input', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/order');

  await ctx.listPages()[0]?.fill('textarea', 'new words');

  const reply = await ctx.ask({ kind: 'save-page', tab: 't1', page: page.page });

  const html = reply.kind === 'file' ? Buffer.from(reply.base64, 'base64').toString('utf8') : '';

  const held = [
    'Order 41',
    'Paid in full',
    'from the server',
    'old words',
    'new words',
    '4242',
    'window.kept',
    '<!DOCTYPE html>',
  ].filter((words) => html.includes(words));

  const isUntouched = await ctx.listPages()[0]?.inputValue('input');

  expect(held).toStrictEqual(['Order 41', 'Paid in full', '<!DOCTYPE html>']);
  expect(isUntouched).toBe('from the server');
});

test('it saves what a page keeps in shadow roots, each as part of the element that shows it', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/shadow');
  const reply = await ctx.ask({ kind: 'save-page', tab: 't1', page: page.page });

  const html = reply.kind === 'file' ? Buffer.from(reply.base64, 'base64').toString('utf8') : '';

  const held = [
    '<sign-in><template shadowrootmode="open"><label>Card number</label>',
    '<inner-part><template shadowrootmode="open"><p>Forgot it?</p>',
    'Tools',
    '4242',
    'window.kept',
  ].filter((words) => html.includes(words));

  expect(held).toStrictEqual([
    '<sign-in><template shadowrootmode="open"><label>Card number</label>',
    '<inner-part><template shadowrootmode="open"><p>Forgot it?</p>',
    'Tools',
  ]);
});

test('it saves nothing of a page that the tab has left', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/order');

  await ctx.ask({ kind: 'navigate', tab: 't1', url: `${ctx.shop}/`, withPicture: false });

  const reply = await ctx.ask({ kind: 'save-page', tab: 't1', page: page.page });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'changed' });
});

test('it says where a tab landed, and which fields the page there shows', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.ask({
    kind: 'navigate',
    tab: 't1',
    url: `${ctx.shop}/account?note=tide#pool`,
    withPicture: false,
  });

  const reply = await ctx.ask({
    kind: 'read-landing',
    tab: 't1',
    page: page.page,
    paymentOrigins: [],
    timeLimitMs: 1000,
  });

  expect(reply).toStrictEqual({
    kind: 'landing',
    origin: ctx.shop,
    address: `${ctx.shop}/account`,
    hasMoved: true,
    hasPasswordField: true,
    hasCardField: false,
    bankCheck: 'none',
  });
});

test.each([
  ['the title of another tab', 'Seeds'],
  ['a title that ends in a no-break space', 'Tools\u{A0}'],
  ['no title', ''],
])('it names the tab in front when its page takes %s', async (_name, title) => {
  const ctx = await setupTest();

  await ctx.open('/');

  const page = await ctx.open('/tools');

  await ctx.listPages()[1]?.evaluate(`document.title = ${JSON.stringify(title)}`);

  const reply = await ctx.ask({ kind: 'screen' });

  expect(reply).toMatchObject({
    kind: 'screen',
    picture: { base64: expect.any(String) },
    front: {
      kind: 'browser',
      tab: 't2',
      page: 1,
      address: page.address,
      pageTop: expect.any(Number),
    },
  });
});

test('it acts on nothing while the page in front is too busy to say where it is', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  ignoreRejection(
    ctx.listPages()[0]?.evaluate('for (;;) {}') ?? Promise.resolve(),
    'the page never answers, and closes with the browser',
  );

  const reply = await ctx.ask({
    kind: 'screen-type',
    typed: { kind: 'text', text: 'north bed' },
    expect: { kind: 'browser', tab: 't1', page: 1, address: page.address },
  });

  expect(reply).toStrictEqual({
    kind: 'stopped',
    reason: 'moved',
    mayHaveActed: false,
    front: { kind: 'other', window: 'stub-browser', title: '', isBrowser: true },
  });
});

test('it names a popup with its address, and with no tab', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.listPages()[0]?.context().newPage();
  await ctx.listPages()[1]?.goto(`${ctx.shop}/`);

  const reply = await ctx.ask({
    kind: 'screen-type',
    typed: { kind: 'text', text: 'north bed' },
    expect: { kind: 'browser', tab: 't1', page: 1, address: page.address },
  });

  expect(reply).toMatchObject({
    kind: 'stopped',
    reason: 'moved',
    front: { kind: 'other', title: 'Seeds', address: `${ctx.shop}/`, isBrowser: true },
  });
});
