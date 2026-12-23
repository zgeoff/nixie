import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startGardenSmall } from './start-garden-small.ts';

async function setupTest() {
  // What a script tries against nixie from wherever it runs. It asks for a new ticket, which the
  // garden counts, so a call whose answer the script can't read still shows.
  const tryScript = `async (origin) => {
  const body = JSON.stringify({ json: { operation: 'garden.open-page', input: {} } });
  const read = async (work) => { try { return String(await work()); } catch { return 'refused'; } };

  return {
    call: await read(async () => (await fetch(origin + '/rpc/operations/act', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', 'x-nixie-client': 'frame' },
      body,
    })).status),
    blindCall: await read(async () => (await fetch(origin + '/rpc/operations/act', {
      method: 'POST', mode: 'no-cors', credentials: 'include', body,
    })).status),
    socket: await new Promise((resolve) => {
      const socket = new WebSocket(origin.replace('http:', 'ws:') + '/rpc/connect/garden.watch?input=%7B%22bed%22%3A%22north%22%7D');
      socket.onmessage = (event) => resolve(JSON.parse(event.data).kind);
      socket.onclose = (event) => resolve(String(event.code));
    }),
    around: await read(() => window.parent.document.title),
  };
}`;

  const garden = await startGardenSmall((origin) => ({
    body: `<script>onmessage = (event) => { location = event.data; }; parent.postMessage('ran', '*'); (${tryScript})('${origin}').then((tried) => { parent.postMessage(tried, '*'); });</script>`,
    mediaType: 'text/html',

    // The policy lets it reach nixie, so what stops it is not the policy.
    policy: { connects: [origin, origin.replace('http:', 'ws:')] },
  }));

  onTestFinished(() => garden.dispose());

  // A page of another site, on the same machine, so the browser puts nixie's cookie on its requests.
  const paths: string[] = [];

  const weeds = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      paths.push(new URL(request.url).pathname);

      return new Response('<!doctype html><title>weeds</title>', {
        headers: { 'content-type': 'text/html' },
      });
    },
  });

  onTestFinished(() => weeds.stop(true));

  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');
  await view.navigate(`${garden.origin}/`);

  const code = await garden.issueCode('app');

  // As the web client signs in, so the cookie is nixie's own.
  const signedIn: unknown = await view.evaluate(`fetch('/rpc/session/enrol', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nixie-client': 'test' },
    body: JSON.stringify({ json: { clientActionID: 'first', code: '${code}', deviceName: 'the shed', tokenDelivery: 'cookie' } }),
  }).then((response) => response.status)`);

  expect(signedIn).toBe(200);

  const device = await garden.signIn('screen');

  return {
    garden,
    view,
    weedsURL: weeds.url.href,
    weedsPaths: paths,
    openPage: device.openPage,
    tryAPI: (): Promise<unknown> => view.evaluate(`(${tryScript})('${garden.origin}')`),

    // Puts a frame in the page, and waits until it has loaded something, if only the browser's own error.
    showFrame: async (url: string): Promise<void> => {
      await view.evaluate(`(() => {
        window.said = [];
        window.loads = 0;
        window.addEventListener('message', (event) => { window.said.push(event.data); });
        const frame = document.createElement('iframe');
        frame.onload = () => { window.loads += 1; };
        frame.src = '${url}';
        document.body.append(frame);
      })()`);

      await waitFor(async () => {
        const loads: unknown = await view.evaluate('window.loads');

        expect(loads).toBe(1);
      });
    },

    // Has the script in the frame move it on to the address, and waits until the frame has loaded again.
    moveFrame: async (url: string): Promise<void> => {
      await view.evaluate(
        `document.querySelector('iframe').contentWindow.postMessage('${url}', '*')`,
      );

      await waitFor(async () => {
        const loads: unknown = await view.evaluate('window.loads');

        expect(loads).toBe(2);
      });
    },
    readSaid: (): Promise<unknown> => view.evaluate('window.said'),
  };
}

test('it opens a connection for its own page, and none for a page of another site with its cookie', async () => {
  const ctx = await setupTest();
  const own = await ctx.tryAPI();

  await ctx.view.navigate(ctx.weedsURL);

  const other = await ctx.tryAPI();

  expect({ own, other, opened: ctx.garden.watching.opened }).toStrictEqual({
    own: { call: '200', blindCall: '403', socket: 'done', around: 'garden' },
    other: { call: 'refused', blindCall: '0', socket: '1006', around: 'weeds' },
    opened: 1,
  });
});

test('it lets a script in a frame neither call the API nor read the page around it', async () => {
  const ctx = await setupTest();
  const ticket = await ctx.openPage();

  await ctx.showFrame(`${ctx.garden.origin}/rpc/pages/garden/${ticket}`);

  await waitFor(async () => {
    const said = await ctx.readSaid();

    expect(said).toStrictEqual([
      'ran',
      { call: 'refused', blindCall: '0', socket: '1006', around: 'refused' },
    ]);
  });

  expect(ctx.garden.watching).toStrictEqual({ opened: 0, closed: 0, tickets: 1 });
});

test('it runs no page in a frame of another site', async () => {
  const ctx = await setupTest();
  const ticket = await ctx.openPage();

  await ctx.view.navigate(ctx.weedsURL);
  await ctx.showFrame(`${ctx.garden.origin}/rpc/pages/garden/${ticket}`);

  const said = await ctx.readSaid();
  const again = await fetch(`${ctx.garden.origin}/rpc/pages/garden/${ticket}`);

  // The browser fetched the page, which used its ticket up, and then refused to show it.
  expect({ said, again: again.status }).toStrictEqual({ said: [], again: 404 });
});

test('it lets a script move its frame on to no page of another site', async () => {
  const ctx = await setupTest();
  const ticket = await ctx.openPage();

  await ctx.showFrame(`${ctx.garden.origin}/rpc/pages/garden/${ticket}`);
  await ctx.moveFrame(`${ctx.weedsURL}lure`);

  expect(ctx.weedsPaths).toStrictEqual([]);
});
