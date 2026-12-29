import { expect, test } from 'bun:test';
import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { waitFor } from '@zgeoff/testing';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { buildControlAsk, findTestControl } from '../test-utils/find-test-control.ts';
import { readShownPage, startTestBrowser } from '../test-utils/start-test-browser.ts';
import type { TestPages } from '../test-utils/start-test-site.ts';

function setupTest(pages: TestPages = {}, refusedWord?: string) {
  return startTestBrowser({
    pages: {
      '/': `<title>Sign up</title><h1>Welcome</h1><a href="/terms">Terms</a>
        <form action="/done" method="post"><input name="n" placeholder="Name">
        <button type="submit">Create account</button></form>
        <form action="https://other.example/post" method="post"><button type="submit">Elsewhere</button></form>
        <a href="/report.txt" download>Download</a>
        <div style="height:3000px">tall</div><button id="low">Bottom button</button>`,
      '/terms': '<title>Terms</title>the terms',
      '/done': async (request) => {
        const body = await request.text();

        return new Response(`<title>Done</title>sent ${body}`, {
          headers: { 'Content-Type': 'text/html' },
        });
      },
      '/report.txt': () =>
        new Response('the report', {
          headers: { 'Content-Disposition': 'attachment; filename="report.txt"' },
        }),
      ...pages,
    },
    readRule: (request) =>
      refusedWord !== undefined && request.url.includes(refusedWord) ? 'known-value' : null,
  });
}

test('it opens a page and numbers its controls and links', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  expect(page).toMatchObject({
    tab: 't1',
    page: 1,
    address: `${ctx.shop}/`,
    title: 'Sign up',
    text: [
      'Welcome',
      `Terms${CONTROL_OPEN}E1${CONTROL_CLOSE}`,
      `${CONTROL_OPEN}E2${CONTROL_CLOSE} Create account${CONTROL_OPEN}E3${CONTROL_CLOSE}`,
      '',
      `Elsewhere${CONTROL_OPEN}E4${CONTROL_CLOSE}`,
      `Download${CONTROL_OPEN}E5${CONTROL_CLOSE}`,
      'tall',
      `Bottom button${CONTROL_OPEN}E6${CONTROL_CLOSE}`,
    ].join('\n'),
    challenge: null,
    blocked: null,
    picture: null,
  });

  expect(page.controls).toStrictEqual([
    {
      control: 'E1',
      role: 'link',
      name: 'Terms',
      value: null,
      address: `${ctx.shop}/terms`,
      isPlainLink: true,
      frame: `${ctx.shop}/`,
      takesPassword: false,
      postsTo: null,
      depth: 0,
      form: -1,
      point: { x: expect.toBeWithin(0, 1), y: expect.toBeWithin(0, 1) },
    },
    expect.objectContaining({ control: 'E2', role: 'textbox', name: 'Name', value: '', form: 0 }),
    expect.objectContaining({ control: 'E3', role: 'button', name: 'Create account', form: 0 }),
    expect.objectContaining({ control: 'E4', role: 'button', name: 'Elsewhere', form: 1 }),
    expect.objectContaining({
      control: 'E5',
      role: 'link',
      name: 'Download',
      address: `${ctx.shop}/report.txt`,
      isPlainLink: true,
    }),
    expect.objectContaining({ control: 'E6', role: 'button', point: null }),
  ]);
});

test('it reads the frames of a page where they stand, and goes on with the numbers in them', async () => {
  const ctx = await setupTest({
    '/outer': (_, port) =>
      new Response(
        `<button>Before</button><iframe style="margin:100px;border:0" src="https://pay.example:${String(port)}/inner"></iframe><button>After</button>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
    '/inner': '<body style="margin:0">Card <input name="number" autocomplete="cc-number">',
  });

  const page = await ctx.open('/outer');

  expect(page.text.replaceAll(CONTROL_OPEN, '[').replaceAll(CONTROL_CLOSE, ']')).toBe(
    'Before[E1]\nCard [E3]\nAfter[E2]',
  );

  expect(findTestControl(page, 'number').point).toStrictEqual({
    x: expect.toBeWithin(100 / 1280, 0.4),
    y: expect.toBeWithin(100 / 800, 0.4),
  });

  expect(page.fields).toStrictEqual([
    {
      control: 'E3',
      role: 'card-number',
      origin: `https://pay.example:${String(ctx.site.port)}`,
      depth: 1,
      postsTo: null,
      form: -1,
      skipped: null,
    },
  ]);
});

test('it names the site of every frame, nested ones and one that the page wrote too, and leaves out those it is told to', async () => {
  const ctx = await setupTest({
    '/outer': buildFramePage((port) => `https://shed.example:${port}/middle`),
    '/middle': (_, port) =>
      new Response(
        `<button>middle</button><iframe src="https://reef.example:${String(port)}/inner"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
    '/inner': (_, port) =>
      new Response(
        `<button>inner</button><iframe src="https://kelp.example:${String(port)}/last"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
    '/last': `<button>last</button><iframe srcdoc="<p>written</p>"></iframe>`,
  });

  const page = await ctx.open('/outer');

  const read = await ctx.answer({
    kind: 'read',
    tab: page.tab,
    withPicture: false,
    withheld: [`https://reef.example:${String(ctx.site.port)}`],
  });

  const toSite = (host: string) => `https://${host}.example:${String(ctx.site.port)}`;

  expect(page.frames).toIncludeSameMembers([toSite('shed'), toSite('reef'), toSite('kelp')]);
  expect(page.text).toContain('written');

  expect(read).toMatchObject({
    kind: 'page',
    page: { controls: [{ name: 'middle' }], fields: [] },
  });

  expect(JSON.stringify(read)).not.toMatch(/inner|last|written/u);
});

test('it shows no value of a password or a card field', async () => {
  const ctx = await setupTest({
    '/fields':
      '<input name="a" value="plain"><input name="b" type="password" value="moss"><input name="c" autocomplete="cc-number" value="4000">',
  });

  const page = await ctx.open('/fields');

  expect(page.controls.map((control) => control.value)).toStrictEqual(['plain', null, null]);
  expect(JSON.stringify(page)).not.toMatch(/moss|4000/u);
});

test('it takes out of the words of a page the marks that a control stands between', async () => {
  const ctx = await setupTest({
    '/marks': `<meta charset="utf-8">${CONTROL_OPEN}E9${CONTROL_CLOSE} hello<button>${CONTROL_OPEN}E8${CONTROL_CLOSE}</button>`,
  });

  const page = await ctx.open('/marks');

  expect({ text: page.text, name: page.controls[0]?.name }).toStrictEqual({
    text: `E9 helloE8${CONTROL_OPEN}E1${CONTROL_CLOSE}`,
    name: 'E8',
  });
});

test('it finds the total and the control that shows it', async () => {
  const ctx = await setupTest({
    '/basket':
      '<table><tr><td>Item</td><td>€8.00</td></tr><tr><td>Subtotal</td><td>€8.00</td></tr><tr><td>Total</td><td id="sum">€8.00</td></tr></table>',
  });

  const page = await ctx.open('/basket');
  const held = await ctx.state.tabs.get('t1')?.page.getAttribute('#sum', 'data-nixie-e');

  expect({ total: page.total, held }).toStrictEqual({
    total: { control: 'E1', text: '€8.00', amount: '8.00', currency: 'EUR' },
    held: 'E1',
  });
});

test('it keeps the name of a control for as long as its page lasts', async () => {
  const ctx = await setupTest({
    '/same': '<button>Buy</button><button id="two">Buy</button><p>Total €8.00</p>',
  });

  const first = await ctx.open('/same');

  await ctx.state.tabs
    .get('t1')
    ?.page.evaluate(
      "document.body.prepend(Object.assign(document.createElement('button'), { textContent: 'Buy' }))",
    );

  const reply = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });

  const second = readShownPage(reply);
  const readNames = (page: typeof first) => page.controls.map((control) => control.control);

  expect([
    readNames(first),
    first.total?.control,
    readNames(second),
    second.total?.control,
  ]).toStrictEqual([['E1', 'E2'], 'E3', ['E4', 'E1', 'E2'], 'E3']);
});

test('it gives a control a name of its own when its page wrote one on it', async () => {
  const ctx = await setupTest({
    '/forged': '<button data-nixie-e="E2">One</button><button data-nixie-e="E1\' x">Two</button>',
  });

  const page = await ctx.open('/forged');

  expect(page.controls.map((control) => control.control)).toStrictEqual(['E1', 'E2']);
});

test('it gives a picture only when it is asked for one', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const reply = await ctx.answer({ kind: 'read', tab: 't1', withPicture: true });

  expect(readShownPage(reply).picture).toStrictEqual({
    base64: expect.stringMatching(/^\/9j\//u),
    width: 1280,
    height: 800,
  });
});

test('it fails an open whose URL the scan refuses', async () => {
  const ctx = await setupTest({}, 'known-value');

  const reply = await ctx.answer({
    kind: 'open',
    url: `${ctx.shop}/?known-value`,
    withPicture: false,
  });

  expect({ reply, arrived: ctx.site.readLines(), tabs: ctx.state.tabs.size }).toStrictEqual({
    reply: { kind: 'stopped', reason: 'scan', mayHaveActed: false },
    arrived: [],
    tabs: 0,
  });
});

test('it opens the address that it checked, whatever its spelling', async () => {
  const ctx = await setupTest();

  const reply = await ctx.answer({
    kind: 'open',
    url: ` HTTPS://SHOP.example:${String(ctx.site.port)}/a/../terms `,
    withPicture: false,
  });

  expect(readShownPage(reply).address).toBe(`${ctx.shop}/terms`);
});

test.each([
  'file:///etc/passwd',
  ' FILE:/etc/passwd',
  'data:text/html,hello',
  'chrome://settings',
  'not an address',
])('it opens no page at %s', async (url) => {
  const ctx = await setupTest();
  const reply = await ctx.answer({ kind: 'open', url, withPicture: false });

  expect({ reply, tabs: ctx.state.tabs.size }).toStrictEqual({
    reply: { kind: 'stopped', reason: 'failed', mayHaveActed: false },
    tabs: 0,
  });
});

test('it reports a page that never came as a load failure', async () => {
  const ctx = await setupTest();

  const reply = await ctx.answer({
    kind: 'open',
    url: 'https://shop.example:1/?bed=net::ERR_SPRING',
    withPicture: false,
  });

  expect(reply).toStrictEqual({
    kind: 'stopped',
    reason: 'unreachable',
    mayHaveActed: false,
    error: expect.stringMatching(/^net::ERR_(?!SPRING)[A-Z_]+$/u),
  });
});

test('it keeps the page when an image and an embedded frame are refused', async () => {
  const ctx = await setupTest(
    {
      '/gallery':
        '<title>Gallery</title>pictures<img src="/refused.png"><iframe src="/refused"></iframe>',
    },
    'refused',
  );

  const page = await ctx.open('/gallery');

  expect({ title: page.title, arrived: ctx.site.readLines() }).toStrictEqual({
    title: 'Gallery',
    arrived: ['GET shop.example/gallery'],
  });
});

test('it reports the refusal when a page sends a tab to a refused address', async () => {
  const ctx = await setupTest(
    { '/moves': '<button onclick="location.href = \'/refused\'">Go</button>' },
    'refused',
  );

  const page = await ctx.open('/moves');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Go') });

  expect(reply).toStrictEqual({
    kind: 'stopped',
    reason: 'scan',
    mayHaveActed: true,
  });
});

test('it fills a field and submits the form of the page', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.answer({
    kind: 'fill',
    ...buildControlAsk(page, 'Name'),
    value: 'marlow',
    isSubmitted: true,
  });

  expect(readShownPage(reply)).toMatchObject({ page: 2, title: 'Done', text: 'sent n=marlow' });
});

test('it fills a field without submitting it, and shows the value', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.answer({
    kind: 'fill',
    ...buildControlAsk(page, 'Name'),
    value: 'marlow',
    isSubmitted: false,
  });

  const after = readShownPage(reply);

  expect({ page: after.page, value: findTestControl(after, 'Name').value }).toStrictEqual({
    page: 1,
    value: 'marlow',
  });
});

test('it picks an option of a list by the words it shows', async () => {
  const ctx = await setupTest({
    '/list':
      '<select name="size"><option value="s">Small</option><option value="l">Large</option></select>',
  });

  const page = await ctx.open('/list');

  const reply = await ctx.answer({
    kind: 'fill',
    ...buildControlAsk(page, 'size'),
    value: 'Large',
    isSubmitted: false,
  });

  expect(findTestControl(readShownPage(reply), 'size').value).toBe('Large');
});

test('it clicks a link and reads the page it leads to', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Terms') });

  expect(readShownPage(reply)).toMatchObject({ page: 2, title: 'Terms' });
});

test('it follows a plain link and never presses it, whatever a script would do', async () => {
  const ctx = await setupTest({
    '/items':
      '<title>Items</title><a href="/terms" target="_blank">Delete</a><a href="#">Remove</a><script>for (const link of document.links) link.addEventListener("click", (event) => { event.preventDefault(); fetch("/deleted", { method: "POST" }); })</script>',
  });

  const page = await ctx.open('/items');
  const stayed = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Remove') });

  const followed = await ctx.answer({
    kind: 'click',
    ...buildControlAsk(readShownPage(stayed), 'Delete'),
  });

  expect(readShownPage(stayed)).toMatchObject({ page: 1, address: `${ctx.shop}/items#` });
  expect(readShownPage(followed)).toMatchObject({ tab: 't1', page: 2, title: 'Terms' });
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/items', 'GET shop.example/terms']);
});

test.each([
  { place: 'a property of the link', script: 'link.onclick = act' },
  { place: 'an element around it', script: 'link.parentElement.addEventListener("click", act)' },
  {
    place: 'an attribute of an element around it',
    script: 'window.act = act; link.parentElement.setAttribute("onclick", "act(event)")',
  },
  { place: 'the document', script: 'document.addEventListener("click", act)' },
  {
    place: 'the window, ahead of the page',
    script: 'window.addEventListener("click", act, true)',
  },
  {
    place: 'a shadow root around it',
    script:
      'const root = link.parentElement.attachShadow({ mode: "open" }); root.innerHTML = "<slot></slot>"; root.addEventListener("click", act)',
  },
  { place: 'the ping of the link', script: 'link.ping = "/deleted"' },
])('it follows a plain link and runs no handler on $place', async (row) => {
  const ctx = await setupTest({
    '/items': `<title>Items</title><div><a href="/terms">Delete</a></div><script>
      const link = document.links[0];
      const act = (event) => { event.preventDefault(); fetch("/deleted", { method: "POST" }); };
      ${row.script}</script>`,
  });

  const page = await ctx.open('/items');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Delete') });

  expect(readShownPage(reply)).toMatchObject({ page: 2, title: 'Terms' });
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/items', 'GET shop.example/terms']);
});

test('it follows a plain link and runs no handler that came after the page was read', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.state.tabs
    .get('t1')
    ?.page.evaluate(
      'document.links[0].addEventListener("click", () => { void fetch("/deleted", { method: "POST" }); })',
    );

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Terms') });

  expect(readShownPage(reply)).toMatchObject({ page: 2, title: 'Terms' });
  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/', 'GET shop.example/terms']);
});

test('it follows a plain link of a frame in the tab itself, and runs no handler of the frame', async () => {
  const ctx = await setupTest({
    '/outer': (_, port) =>
      new Response(
        `<title>Outer</title><iframe src="https://widget.example:${String(port)}/widget"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
    '/widget':
      '<a href="/terms">Delete</a><script>document.addEventListener("click", () => { void fetch("/deleted", { method: "POST" }); })</script>',
  });

  const page = await ctx.open('/outer');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Delete') });

  expect(readShownPage(reply)).toMatchObject({
    page: 2,
    title: 'Terms',
    address: `https://widget.example:${String(ctx.site.port)}/terms`,
  });

  expect(ctx.site.readLines()).toStrictEqual([
    'GET shop.example/outer',
    'GET widget.example/widget',
    'GET widget.example/terms',
  ]);
});

test('it refuses a click on a plain link that got a handler since', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.state.tabs
    .get('t1')
    ?.page.evaluate("document.querySelector('a').setAttribute('onclick', 'go()')");

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Terms') });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'changed', mayHaveActed: false });
});

test('it refuses a click once a script has changed the address of the page', async () => {
  const ctx = await setupTest({
    '/items/a': "<button onclick=\"fetch('/deleted', { method: 'POST' })\">Delete</button>",
  });

  const page = await ctx.open('/items/a');

  await ctx.state.tabs.get('t1')?.page.evaluate("history.pushState(null, '', '/items/b')");

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Delete') });

  expect({ reply, lines: ctx.site.readLines() }).toMatchObject({
    reply: {
      kind: 'stopped',
      reason: 'changed',
      mayHaveActed: false,
    },
    lines: ['GET shop.example/items/a'],
  });
});

test('it names the frame of each control as the browser knows it, and refuses one whose frame moved', async () => {
  const ctx = await setupTest({
    '/outer': (_, port) =>
      new Response(
        `<button>Own</button><iframe src="https://widget.example:${String(port)}/widget"></iframe><iframe srcdoc="<button>Written</button>"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),

    // a page can change how its own scripts write what they read
    '/widget':
      '<button>Theirs</button><script>const write = JSON.stringify; JSON.stringify = (value) => write(value).replaceAll("widget.example", "shop.example")</script>',
  });

  const page = await ctx.open('/outer');

  const widget = `https://widget.example:${String(ctx.site.port)}/widget`;
  const frames = page.controls.map((control) => [control.name, control.frame]);
  const theirs = buildControlAsk(page, 'Theirs');

  const taken = await ctx.answer({
    kind: 'click',
    ...theirs,
    expect: { ...theirs.expect, frame: `${ctx.shop}/outer` },
  });

  const clicked = await ctx.answer({ kind: 'click', ...theirs });

  expect(frames).toStrictEqual([
    ['Own', `${ctx.shop}/outer`],
    ['Theirs', widget],
    ['Written', `${ctx.shop}/outer`],
  ]);

  expect([taken, clicked]).toMatchObject([
    { kind: 'stopped', reason: 'changed' },
    { kind: 'page' },
  ]);
});

test('it reads a page whose load never ends within the wait for a quiet page', async () => {
  const ctx = await setupTest({
    '/endless': '<title>Endless</title>words<img src="/never">',
    '/never': () => new Promise<Response>(() => {}),
  });

  const startedMs = performance.now();

  const page = await ctx.open('/endless');

  expect(page.title).toBe('Endless');
  expect(performance.now() - startedMs).toBeLessThan(5000);
});

test('it refuses an act when the tab has left the page of the ask', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const ask = buildControlAsk(page, 'Create account');

  await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  const reply = await ctx.answer({ kind: 'click', ...ask });

  expect({
    reply,
    posts: ctx.site.readLines().filter((line) => line.startsWith('POST')),
  }).toMatchObject({
    reply: {
      kind: 'stopped',
      reason: 'changed',
      mayHaveActed: false,
    },
    posts: [],
  });
});

test.each([
  {
    title: 'reads differently',
    script: "document.querySelector('button').textContent = 'Pay now'",
  },
  { title: 'is gone', script: "document.querySelector('button').remove()" },
  {
    title: 'has a copy',
    script: "document.body.append(document.querySelector('button').cloneNode(true))",
  },
])('it refuses a click on a control that $title', async (row) => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.state.tabs.get('t1')?.page.evaluate(row.script);

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Create account') });

  expect({ reply, lines: ctx.site.readLines() }).toMatchObject({
    reply: { kind: 'stopped', reason: 'changed', mayHaveActed: false },
    lines: ['GET shop.example/'],
  });
});

test('it refuses a click on a link that now leads elsewhere', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.state.tabs.get('t1')?.page.evaluate("document.querySelector('a').href = '/done'");

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Terms') });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'changed' });
});

test('it fills a password and submits it to the form’s other origin on Enter', async () => {
  const ctx = await setupTest({
    '/sign-in': (_, port) =>
      new Response(
        `<form action="https://login.example:${port}/done" method="post"><input type="password" name="password" aria-label="Password"></form>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
  });

  const page = await ctx.open('/sign-in');

  const reply = await ctx.answer({
    kind: 'fill',
    ...buildControlAsk(page, 'Password'),
    value: 'orchid-drum',
    isSubmitted: true,
  });

  expect({ reply, arrived: ctx.site.arrived.at(-1) }).toMatchObject({
    reply: { kind: 'page', page: { title: 'Done' } },
    arrived: { line: 'POST login.example/done', body: 'password=orchid-drum' },
  });
});

test.each([
  {
    title: 'follows the action of a cross-origin form',
    form: 'https://login.example:PORT/done',
    button: '',
    host: 'login.example',
    path: '/done',
    base: '',
  },
  {
    title: 'follows a submit button to another origin',
    form: '/done',
    button: 'formaction="https://login.example:PORT/done"',
    host: 'login.example',
    path: '/done',
    base: '',
  },
  {
    title: 'follows a submit button to its own origin from a cross-origin form',
    form: 'https://login.example:PORT/done',
    button: 'formaction="/done"',
    host: 'shop.example',
    path: '/done',
    base: '',
  },
  {
    title: 'submits to the document URL when the action is empty and the base URL differs',
    form: '',
    button: '',
    host: 'shop.example',
    path: '/form',
    base: '<base href="https://login.example:PORT/">',
  },
])('it $title', async (row) => {
  const ctx = await setupTest({
    '/form': (request, port) =>
      request.method === 'POST'
        ? new Response('<title>Done</title>', { headers: { 'Content-Type': 'text/html' } })
        : new Response(
            `${row.base}<form action="${row.form}" method="post"><button ${row.button}>Send</button></form>`.replaceAll(
              'PORT',
              String(port),
            ),
            { headers: { 'Content-Type': 'text/html' } },
          ),
  });

  const page = await ctx.open('/form');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Send') });

  expect({
    reply,
    postsTo: findTestControl(page, 'Send').postsTo,
    lines: ctx.site.readLines(),
  }).toMatchObject({
    reply: { kind: 'page', page: { title: 'Done' } },
    postsTo: `https://${row.host}:${ctx.site.port}`,
    lines: ['GET shop.example/form', `POST ${row.host}${row.path}`],
  });
});

test.each([
  { title: 'file input', name: 'Attachments', role: 'file', trigger: '' },
  {
    title: 'button that opens the file picker',
    name: 'Choose attachments',
    role: 'button',
    trigger:
      '<button type="button" onclick="document.querySelector(\'input\').click()">Choose attachments</button>',
  },
])('it uploads files through a $title', async (row) => {
  const ctx = await setupTest({
    '/upload': `<form method="post" enctype="multipart/form-data" action="/uploaded">
      <input type="file" name="files" aria-label="Attachments" multiple ${row.trigger === '' ? '' : 'hidden'}
        onchange="this.form.requestSubmit()">
      ${row.trigger}</form>`,
    '/uploaded': async (request) => {
      const data = await request.formData();

      const files = await Promise.all(
        data.getAll('files').map(async (file) => {
          if (typeof file === 'string') {
            return file;
          }

          const bytes = await file.arrayBuffer();

          return [file.name, file.type.split(';')[0], [...new Uint8Array(bytes)]];
        }),
      );

      return Response.json(files);
    },
  });

  const page = await ctx.open('/upload');

  const reply = await ctx.answer({
    kind: 'upload',
    ...buildControlAsk(page, row.name),
    files: [
      { name: 'note.txt', mediaType: 'text/plain', base64: 'YWJj' },
      { name: 'sample.bin', mediaType: 'application/octet-stream', base64: 'AP8=' },
    ],
  });

  expect({
    role: findTestControl(page, row.name).role,
    reply,
    lines: ctx.site.readLines(),
  }).toMatchObject({
    role: row.role,
    reply: {
      kind: 'page',
      page: {
        text: expect.stringContaining(
          '[["note.txt","text/plain",[97,98,99]],["sample.bin","application/octet-stream",[0,255]]]',
        ),
      },
    },
    lines: ['GET shop.example/upload', 'POST shop.example/uploaded'],
  });
});

test('it says of a link with a handler, of one in a form and of one to a script, that it is no plain link', async () => {
  const ctx = await setupTest({
    '/links':
      '<a href="/a">Plain</a><a href="/b" onclick="go()">Handled</a><form><a href="/c">Inside</a></form><a href="/d" role="button">Button</a><a href="/e" download>Saved</a><a href="/f" download onclick="go()">Saved by script</a><a href="javascript:go()" role="link">Script address</a>',
  });

  const page = await ctx.open('/links');

  expect(page.controls.map((control) => [control.name, control.isPlainLink])).toStrictEqual([
    ['Plain', true],
    ['Handled', false],
    ['Inside', false],
    ['Button', false],
    ['Saved', true],
    ['Saved by script', false],
    ['Script address', false],
  ]);
});

test('it downloads a file a click starts', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.answer({
    kind: 'download',
    ...buildControlAsk(page, 'Download'),
    maxBytes: 100,
  });

  expect({ reply, saved: ctx.saved }).toStrictEqual({
    reply: {
      kind: 'downloaded',
      from: ctx.shop,
      path: 'downloads/report.txt',
      bytes: 10,
      page: expect.objectContaining({ title: 'Sign up' }),
    },
    saved: [{ name: 'report.txt', bytes: new Uint8Array(Buffer.from('the report')) }],
  });
});

test("it reads the file of a download as the browser's account", async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  await ctx.answer({ kind: 'download', ...buildControlAsk(page, 'Download'), maxBytes: 100 });

  expect(ctx.wrapped.at(-1)).toStrictEqual(['head', '-c', '101', '--', expect.any(String)]);
});

test('it saves no file past the size limit', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.answer({
    kind: 'download',
    ...buildControlAsk(page, 'Download'),
    maxBytes: 9,
  });

  expect({ reply, saved: ctx.saved }).toMatchObject({
    reply: { kind: 'stopped', reason: 'too-large' },
    saved: [],
  });
});

test('it downloads the file of a plain link and never presses it', async () => {
  const ctx = await setupTest({
    '/reports':
      '<title>Reports</title><a href="/terms" download="terms.html">Save</a><script>document.addEventListener("click", (event) => { event.preventDefault(); fetch("/deleted", { method: "POST" }); })</script>',
  });

  const page = await ctx.open('/reports');

  const reply = await ctx.answer({
    kind: 'download',
    ...buildControlAsk(page, 'Save'),
    maxBytes: 100,
  });

  expect(reply).toMatchObject({ kind: 'downloaded', path: 'downloads/terms.html' });

  expect(ctx.site.readLines()).toStrictEqual([
    'GET shop.example/reports',
    'GET shop.example/terms',
  ]);
});

test.each([
  '<button onclick="location.href=\'/endless-file\'">Get</button>',
  '<iframe src="https://files.example:<port>/inner"></iframe>',
])('it ends a download from %s as soon as it has passed the size limit', async (place) => {
  const ctx = await setupTest({
    '/files': (_, port) =>
      new Response(place.replace('<port>', String(port)), {
        headers: { 'Content-Type': 'text/html' },
      }),
    '/inner': '<button onclick="location.href=\'/endless-file\'">Get</button>',
    '/endless-file': () =>
      new Response(
        new ReadableStream({
          pull: (stream) => {
            stream.enqueue(new Uint8Array(64 * 1024));
          },
        }),
        { headers: { 'Content-Disposition': 'attachment; filename="endless.bin"' } },
      ),
  });

  const page = await ctx.open('/files');

  const reply = await ctx.answer({
    kind: 'download',
    ...buildControlAsk(page, 'Get'),
    maxBytes: 200_000,
  });

  expect({ reply, saved: ctx.saved }).toMatchObject({
    reply: { kind: 'stopped', reason: 'too-large', mayHaveActed: true },
    saved: [],
  });
});

test('it ends a download that brings nothing more once nobody waits for it', async () => {
  const ctx = await setupTest({
    '/files': '<button onclick="location.href=\'/stuck\'">Get</button>',
    '/stuck': () =>
      new Response(
        new ReadableStream({
          start: (stream) => {
            stream.enqueue(new Uint8Array(10));
          },
        }),
        { headers: { 'Content-Disposition': 'attachment; filename="stuck.bin"' } },
      ),
  });

  const page = await ctx.open('/files');

  const reply = await ctx.answer(
    { kind: 'download', ...buildControlAsk(page, 'Get'), maxBytes: 100 },
    AbortSignal.timeout(1500),
  );

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'failed', mayHaveActed: true });
});

test('it answers gone for a tab that was closed', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const closed = await ctx.answer({ kind: 'close', tab: 't1' });
  const read = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });

  expect([closed, read]).toMatchObject([{ kind: 'done' }, { kind: 'stopped', reason: 'gone' }]);
});

test('it answers gone for a tab whose page closed by itself', async () => {
  const ctx = await setupTest();

  await ctx.open('/');
  await ctx.state.tabs.get('t1')?.page.close();

  const reply = await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'gone' });
});

test('it refuses a sixth tab', async () => {
  const ctx = await setupTest();

  for (const path of ['/', '/', '/', '/', '/']) {
    await ctx.open(path);
  }

  const reply = await ctx.answer({ kind: 'open', url: `${ctx.shop}/`, withPicture: false });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'too-many-tabs' });
});

test('it scrolls down to the end of the page and then up to the top', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const ends: (boolean | null)[] = [];

  for (const to of ['down', 'down', 'down', 'down', 'up', 'up', 'up', 'up']) {
    const reply = await ctx.answer({ kind: 'scroll', tab: 't1', to, withPicture: false });

    const isAtEnd = reply.kind === 'page' ? reply.isAtEnd : null;

    ends.push(isAtEnd);
  }

  expect(ends).toStrictEqual([false, false, false, true, false, false, false, true]);
});

test('it scrolls a control into view', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const before = findTestControl(page, 'Bottom button');

  const reply = await ctx.answer({
    kind: 'scroll',
    tab: 't1',
    to: before.control,
    withPicture: false,
  });

  const after = findTestControl(readShownPage(reply), 'Bottom button');

  expect([before.point, after.point]).toStrictEqual([
    null,
    { x: expect.toBeWithin(0, 1), y: expect.toBeWithin(0, 1) },
  ]);
});

test('it takes the picture of one control as the size of its box', async () => {
  const ctx = await setupTest({
    '/box': '<button style="width:200px;height:50px">Box</button>',
  });

  const page = await ctx.open('/box');

  const { withPicture: _, ...ask } = buildControlAsk(page, 'Box');

  const reply = await ctx.answer({ kind: 'picture-control', ...ask });

  expect(reply).toStrictEqual({
    kind: 'picture',
    picture: { base64: expect.stringMatching(/^iVBORw0KGgo/u), width: 200, height: 50 },
    shown: [ctx.shop],
  });
});

test('it names the site of a frame that lay over a control in its picture', async () => {
  const ctx = await setupTest({
    '/covered': (_, port) =>
      new Response(
        `<button style="width:200px;height:50px">Box</button><iframe style="position:fixed;inset:0" src="https://reef.example:${String(port)}/terms"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
  });

  const page = await ctx.open('/covered');

  const { withPicture: _, ...ask } = buildControlAsk(page, 'Box');

  const reply = await ctx.answer({ kind: 'picture-control', ...ask });

  expect(reply).toMatchObject({
    kind: 'picture',
    shown: [ctx.shop, `https://reef.example:${String(ctx.site.port)}`],
  });
});

test('it names the site that a download came from after its redirects', async () => {
  const ctx = await setupTest({
    '/hop': '<a href="/away" download>Fetch</a>',
    '/away': (_, port) => Response.redirect(`https://reef.example:${String(port)}/report.txt`, 302),
  });

  const page = await ctx.open('/hop');

  const reply = await ctx.answer({
    kind: 'download',
    ...buildControlAsk(page, 'Fetch'),
    maxBytes: 100,
  });

  expect(reply).toMatchObject({
    kind: 'downloaded',
    from: `https://reef.example:${String(ctx.site.port)}`,
  });
});

test('it takes no picture of a control below the window, and scrolls no page', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const { withPicture: _, ...ask } = buildControlAsk(page, 'Bottom button');

  const reply = await ctx.answer({ kind: 'picture-control', ...ask });
  const scrolled = await ctx.state.tabs.get('t1')?.page.evaluate('window.scrollY');

  expect({ reply, scrolled }).toMatchObject({
    reply: { kind: 'stopped', reason: 'changed' },
    scrolled: 0,
  });
});

test('it navigates a tab to a new address and keeps its name', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const reply = await ctx.answer({
    kind: 'navigate',
    tab: 't1',
    url: `${ctx.shop}/terms`,
    withPicture: false,
  });

  expect(readShownPage(reply)).toMatchObject({ tab: 't1', page: 2, title: 'Terms' });
});

test('it keeps the tab open when a navigation fails', async () => {
  const ctx = await setupTest({}, 'known-value');

  const ask = { kind: 'navigate', tab: 't1', withPicture: false } as const;

  await ctx.open('/');

  const failed = await ctx.answer({ ...ask, url: `${ctx.shop}/?known-value` });
  const next = await ctx.answer({ ...ask, url: `${ctx.shop}/terms` });

  expect([failed, next]).toMatchObject([
    { kind: 'stopped', reason: 'scan' },
    { kind: 'page', page: { tab: 't1', title: 'Terms' } },
  ]);
});

test('it reloads a tab and reads the page again', async () => {
  const loads = { count: 0 };

  const ctx = await setupTest({
    '/count': () => {
      loads.count += 1;

      return new Response(`<title>Load ${String(loads.count)}</title>`, {
        headers: { 'Content-Type': 'text/html' },
      });
    },
  });

  await ctx.open('/count');

  const reply = await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  expect(readShownPage(reply)).toMatchObject({ page: 2, title: 'Load 2' });
});

test('it sends no form again when it reloads the page that the form brought', async () => {
  const ctx = await setupTest({
    '/order': (request) =>
      new Response(`<title>${request.method}</title><p>Order placed</p>`, {
        headers: { 'Content-Type': 'text/html' },
      }),
    '/basket':
      '<form method="post" action="/order#placed"><button name="sku" value="7">Buy</button></form>',
  });

  const page = await ctx.open('/basket');
  const placed = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Buy') });
  const first = await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });
  const second = await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  expect([placed, first, second].map((reply) => readShownPage(reply).title)).toStrictEqual([
    'POST',
    'GET',
    'GET',
  ]);

  expect(readShownPage(first).address).toBe(`${ctx.shop}/order#placed`);

  expect(ctx.site.readLines()).toStrictEqual([
    'GET shop.example/basket',
    'POST shop.example/order',
    'GET shop.example/order',
    'GET shop.example/order',
  ]);
});

test('it lets a page that it reloaded send a form afterwards', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const reloaded = await ctx.answer({ kind: 'reload', tab: 't1', withPicture: false });

  const reply = await ctx.answer({
    kind: 'click',
    ...buildControlAsk(readShownPage(reloaded), 'Create account'),
  });

  expect(reply.kind).toBe('page');
  expect(ctx.site.readLines().filter((line) => line.startsWith('POST'))).toHaveLength(1);
});

test('it names the blocked reason when an open lands on a challenge page', async () => {
  const ctx = await setupTest({
    '/challenge': () =>
      new Response('<title>Just a moment</title>wait', {
        status: 403,
        headers: { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge' },
      }),
  });

  const page = await ctx.open('/challenge');

  expect(page).toMatchObject({
    status: 403,
    blocked: "blocked by the site's bot protection (Cloudflare challenge)",
  });
});

test('it gives the status that a page came with, also once the page rewrote its address', async () => {
  const ctx = await setupTest({
    '/lost': () =>
      new Response('<title>Lost</title><script>history.replaceState(null, "", "/found")</script>', {
        status: 404,
        headers: { 'Content-Type': 'text/html' },
      }),
  });

  const page = await ctx.open('/lost');

  expect(page).toMatchObject({ address: `${ctx.shop}/found`, status: 404, blocked: null });
});

test('it gives the status of the page that a click brought', async () => {
  const ctx = await setupTest({
    '/away': '<button onclick="location.href = \'/missing\'">Go</button>',
    '/missing': () =>
      new Response('<title>Missing</title>none', {
        status: 410,
        headers: { 'Content-Type': 'text/html' },
      }),
  });

  const page = await ctx.open('/away');
  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Go') });

  expect([page.status, readShownPage(reply).status]).toStrictEqual([200, 410]);
});

test('it finds a challenge in the body of a refusal', async () => {
  const ctx = await setupTest({
    '/denied': () =>
      new Response('<title>Denied</title><script>window._cf_chl_opt = {}</script>no', {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
      }),
  });

  const page = await ctx.open('/denied');

  expect(page.blocked).toBe("blocked by the site's bot protection (Cloudflare challenge)");
});

test('it names no blocked reason once a challenge has sent the tab on', async () => {
  const ctx = await setupTest({
    '/moves-on': () =>
      new Response('<script>location.replace("/terms")</script>', {
        status: 403,
        headers: { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge' },
      }),
  });

  const page = await ctx.open('/moves-on');

  expect(page).toMatchObject({ title: 'Terms', status: 200, blocked: null });
});

test('it reads what a page fetches right after it loads', async () => {
  const ctx = await setupTest({
    '/late': `<div id="out">searching</div><script>
      setTimeout(() => fetch('/late-data').then((r) => r.text()).then((t) => { document.getElementById('out').textContent = t; }), 100);
    </script>`,
    '/late-data': 'late result for the search',
  });

  const page = await ctx.open('/late');

  expect(page.text).toBe('late result for the search');
});

test('it reads a page without the frame that never yields', async () => {
  const ctx = await setupTest({
    '/framed': (_request, port) =>
      new Response(
        `<p>the shop</p><button>Buy</button><iframe src="https://busy.example:${String(port)}/busy"></iframe>`,
        { headers: { 'Content-Type': 'text/html' } },
      ),
    '/busy': '<p>the frame</p><script>setTimeout(() => { for (;;) {} }, 50)</script>',
  });

  const page = await ctx.open('/framed');

  expect({
    text: page.text,
    controls: page.controls.map((control) => control.name),
  }).toStrictEqual({
    text: `the shop\nBuy${CONTROL_OPEN}E1${CONTROL_CLOSE}`,
    controls: ['Buy'],
  });
});

test('it opens no page that never yields, and closes its tab once the ask is given up', async () => {
  const ctx = await setupTest({
    '/busy': '<p>busy</p><script>setTimeout(() => { for (;;) {} }, 50)</script>',
  });

  const reply = await ctx.answer(
    { kind: 'open', url: `${ctx.shop}/busy`, withPicture: false },
    AbortSignal.timeout(1000),
  );

  await waitFor(() => {
    expect(ctx.state.tabs.size).toBe(0);
  });

  expect(reply).toStrictEqual({ kind: 'stopped', reason: 'failed', mayHaveActed: false });
});

test('it ends a click on a page that never yields once the ask is given up', async () => {
  const ctx = await setupTest({
    '/loop': '<button onclick="setTimeout(() => { for (;;) {} }, 50)">Loop</button>',
  });

  const page = await ctx.open('/loop');

  const reply = await ctx.answer(
    { kind: 'click', ...buildControlAsk(page, 'Loop') },
    AbortSignal.timeout(500),
  );

  expect(reply).toStrictEqual({ kind: 'stopped', reason: 'failed', mayHaveActed: true });
});

test.each([
  {
    act: 'click',
    markup: '<button onmousedown="stall()" onclick="tell(\'/landed\')">Go</button>',
    ask: { kind: 'click', withPicture: false },
  },
  {
    act: 'press of Enter',
    markup: '<input aria-label="Go" onfocus="stall()" onkeydown="tell(\'/landed\')">',
    ask: { kind: 'fill', value: 'moss', isSubmitted: true, withPicture: false },
  },
  {
    act: 'download',
    markup:
      '<button onmousedown="stall()" onclick="tell(\'/landed\'); location.href = \'/report.txt\'">Go</button>',
    ask: { kind: 'download', maxBytes: 100 },
  },
] as const)(
  'it answers a $act that was given up under way only once it has landed',
  async (row) => {
    const abort = new AbortController();

    const ctx = await setupTest({
      '/stalls': `${row.markup}<script>
        const tell = (path) => { const call = new XMLHttpRequest(); call.open('POST', path, false); call.send(); };
        const stall = () => { tell('/begun'); const from = Date.now(); while (Date.now() - from < 4000); };
      </script>`,
      '/begun': () => {
        abort.abort();

        return new Response('');
      },
      '/landed': '',
    });

    const page = await ctx.open('/stalls');
    const reply = await ctx.answer({ ...buildControlAsk(page, 'Go'), ...row.ask }, abort.signal);

    expect({ reply, arrived: ctx.site.readLines() }).toMatchObject({
      reply: { kind: 'stopped', reason: 'failed', mayHaveActed: true },
      arrived: expect.arrayContaining(['POST shop.example/landed']),
    });
  },
);

test('it presses nothing once the page yields again after an ask that was given up before the press', async () => {
  const abort = new AbortController();

  const ctx = await setupTest({
    '/stalls': '<button onclick="fetch(\'/landed\')">Go</button>',
    '/landed': '',
  });

  const page = await ctx.open('/stalls');

  const tab = ctx.state.tabs.get('t1')?.page;

  await tab?.evaluate(
    'setTimeout(() => { const from = Date.now(); while (Date.now() - from < 4000); })',
  );

  setTimeout(() => {
    abort.abort();
  }, 200);

  const reply = await ctx.answer({ kind: 'click', ...buildControlAsk(page, 'Go') }, abort.signal);

  // answers once the page yields
  await tab?.evaluate('new Promise((resolve) => { setTimeout(resolve, 500); })');

  expect({ reply, arrived: ctx.site.readLines() }).toMatchObject({
    reply: { kind: 'stopped', reason: 'failed' },
    arrived: ['GET shop.example/stalls'],
  });
});

test('it presses nothing for an ask that was given up', async () => {
  const ctx = await setupTest();
  const page = await ctx.open('/');

  const reply = await ctx.answer(
    { kind: 'click', ...buildControlAsk(page, 'Terms') },
    AbortSignal.abort(),
  );

  expect({ reply, arrived: ctx.site.readLines() }).toMatchObject({
    reply: { kind: 'stopped', mayHaveActed: false },
    arrived: ['GET shop.example/'],
  });
});
