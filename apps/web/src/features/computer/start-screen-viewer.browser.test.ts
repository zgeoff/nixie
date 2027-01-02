import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildScreenBytes } from './test-utils/build-screen-bytes.ts';

async function setupTest() {
  const built = await Bun.build({
    entrypoints: [
      join(import.meta.dir, 'start-screen-viewer.ts'),
      join(import.meta.dir, 'focus-hand-back.ts'),
    ],
    target: 'browser',
  });

  const [script, shortcut] = built.outputs;

  invariant(
    script !== undefined && shortcut !== undefined,
    'the viewer and keyboard shortcut build',
  );

  // The desktop of 40 by 20 shows ten times as large.
  const page = `<!doctype html>
    <button id="before">Before</button>
    <div id="target" tabindex="0" style="position: absolute; left: 0; top: 100px; width: 400px; height: 200px"></div>
    <script type="module">
      import { startScreenViewer } from '/viewer.js';
      import { focusHandBack } from '/shortcut.js';
      document.querySelector('#target').addEventListener('keydown', event => {
        focusHandBack(event,document.querySelector('#before'));
      },true);

      window.heard = { sent: [], shown: 0, copied: [], broken: 0 };
      window.viewer = startScreenViewer(document.querySelector('#target'), {
        send: (bytes) => heard.sent.push([...bytes]),
        onShown: () => { heard.shown += 1; },
        onCopy: (text) => heard.copied.push(text),
        onBroken: () => { heard.broken += 1; },
      });
    </script>`;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/shortcut.js') {
        return new Response(shortcut);
      }

      return path === '/viewer.js'
        ? new Response(script)
        : new Response(page, { headers: { 'content-type': 'text/html' } });
    },
  });

  onTestFinished(() => server.stop(true));

  const view = new Bun.WebView({ backend: 'chrome', width: 600, height: 400 });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate(`http://localhost:${String(server.port)}/`);

  // The page is there before its module has run.
  await waitFor(async () => {
    const kind = await view.evaluate('typeof viewer');

    expect(kind).toBe('object');
  });

  const screen = buildScreenBytes();

  const receive = (bytes: Uint8Array): Promise<unknown> =>
    view.evaluate(`viewer.receive(new Uint8Array(${JSON.stringify([...bytes])}))`);

  // The messages of one type that went to the desktop.
  const readSent = (type: number): Promise<unknown> =>
    view.evaluate(`heard.sent.filter((message) => message[0] === ${String(type)})`);

  return {
    view,
    screen,
    receive,
    readKeys: () => readSent(4),
    readPointer: () => readSent(5),

    // Shows the green screen.
    open: async () => {
      for (const bytes of [...screen.opening, screen.green]) {
        await receive(bytes);
      }
    },
    click: async (x: number, y: number) => {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await view.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    },
  };
}

test('it says once that the desktop shows, and draws it', async () => {
  const ctx = await setupTest();

  await ctx.open();

  await waitFor(async () => {
    const shown = await ctx.view.evaluate('heard.shown');

    expect(shown).toBe(1);
  });

  const pixel = await ctx.view.evaluate(
    `[...document.querySelector('#target canvas').getContext('2d').getImageData(39, 19, 1, 1).data]`,
  );

  expect(pixel).toStrictEqual([10, 200, 30, 255]);
});

test('it sends nothing that you do until input is on', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate(`document.querySelector('#target').focus()`);
  await ctx.view.press('a');
  await ctx.click(200, 200);

  const keys = await ctx.readKeys();
  const pointer = await ctx.readPointer();

  expect({ keys, pointer }).toStrictEqual({ keys: [], pointer: [] });
});

test('it sends the keys and a click at its place on the desktop once input is on', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate(`document.querySelector('#target').focus()`);
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.view.press('a');
  await ctx.click(205, 155);

  const keys = await ctx.readKeys();
  const pointer = await ctx.readPointer();

  expect({ keys, pointer }).toStrictEqual({
    keys: [
      [4, 1, 0, 0, 0, 0, 0, 97],
      [4, 0, 0, 0, 0, 0, 0, 97],
    ],
    pointer: [
      [5, 1, 0, 20, 0, 5],
      [5, 0, 0, 20, 0, 5],
    ],
  });
});

test('it sends a tap of a finger as a click', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate('viewer.setInput(true)');

  await ctx.view.cdp('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 205, y: 155 }],
  });

  await ctx.view.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await waitFor(async () => {
    const pointer = await ctx.readPointer();

    expect(pointer).toStrictEqual([
      [5, 0, 0, 20, 0, 5],
      [5, 1, 0, 20, 0, 5],
      [5, 0, 0, 20, 0, 5],
    ]);
  });
});

test('it sends no more keys or clicks once input is off, and leaves the keyboard its place', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.view.evaluate(`document.querySelector('#target').focus()`);
  await ctx.view.evaluate('viewer.setInput(false)');
  await ctx.view.press('a');
  await ctx.click(205, 155);

  const keys = await ctx.readKeys();
  const pointer = await ctx.readPointer();
  const focused = await ctx.view.evaluate('document.activeElement.id');

  expect({ keys, pointer, focused }).toStrictEqual({ keys: [], pointer: [], focused: 'target' });
});

test('it takes its picture away when it is stopped, and calls no stream broken', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate('viewer.stop()');
  await ctx.receive(ctx.screen.green);

  const after = await ctx.view.evaluate(
    `({ broken: heard.broken, left: document.querySelector('#target').children.length })`,
  );

  expect(after).toStrictEqual({ broken: 0, left: 0 });
});

test('it passes the keyboard on to the desktop only when you go to it', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate(`document.querySelector('#before').focus()`);
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.view.press('b');
  await ctx.view.evaluate(`document.querySelector('#target').focus()`);
  await ctx.view.press('c');

  const keys = await ctx.readKeys();

  expect(keys).toStrictEqual([
    [4, 1, 0, 0, 0, 0, 0, 99],
    [4, 0, 0, 0, 0, 0, 0, 99],
  ]);
});

test('it types a paste with Control up, and lifts Control once you let go of it', async () => {
  const ctx = await setupTest();

  const control = { key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17 };

  await ctx.open();
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.view.evaluate(`document.querySelector('#target').focus()`);
  await ctx.view.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 2, ...control });
  await ctx.view.evaluate(`viewer.paste('é5')`);
  await ctx.view.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...control });

  const keys = await ctx.readKeys();

  expect(keys).toStrictEqual([
    [4, 1, 0, 0, 0, 0, 255, 227],
    [4, 0, 0, 0, 0, 0, 255, 227],
    [4, 1, 0, 0, 0, 0, 0, 53],
    [4, 0, 0, 0, 0, 0, 0, 53],
    [4, 1, 0, 0, 0, 0, 255, 227],
    [4, 0, 0, 0, 0, 0, 255, 227],
  ]);
});

test('it gives the text that the desktop copied', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.receive(ctx.screen.copied);

  const copied = await ctx.view.evaluate('heard.copied');

  expect(copied).toStrictEqual(['tide at 6']);
});

test('it says once that a screen asks for a password, and takes its picture away', async () => {
  const ctx = await setupTest();

  const [version] = ctx.screen.opening;

  invariant(version !== undefined, 'the opening starts with a version');

  await ctx.receive(version);
  await ctx.receive(new Uint8Array([1, 200]));
  await ctx.receive(version);

  const after = await ctx.view.evaluate(
    `({ broken: heard.broken, left: document.querySelector('#target').children.length })`,
  );

  expect(after).toStrictEqual({ broken: 1, left: 0 });
});

test('it releases Control and Alt when you move focus out of the desktop with Ctrl+Alt+Period', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.view.evaluate('viewer.setInput(true)');
  await ctx.view.evaluate("document.querySelector('#target').focus()");
  await ctx.view.press('Tab');
  await ctx.view.press('Escape');

  await ctx.view.cdp('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    modifiers: 2,
    key: 'Control',
    code: 'ControlLeft',
    windowsVirtualKeyCode: 17,
  });

  await ctx.view.cdp('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    modifiers: 3,
    key: 'Alt',
    code: 'AltLeft',
    windowsVirtualKeyCode: 18,
  });

  await ctx.view.cdp('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    modifiers: 3,
    key: '.',
    code: 'Period',
    windowsVirtualKeyCode: 190,
  });

  const focus = await ctx.view.evaluate('document.activeElement.id');
  const keys = await ctx.readKeys();

  expect({ focus, keys }).toStrictEqual({
    focus: 'before',
    keys: [
      [4, 1, 0, 0, 0, 0, 255, 9],
      [4, 0, 0, 0, 0, 0, 255, 9],
      [4, 1, 0, 0, 0, 0, 255, 27],
      [4, 0, 0, 0, 0, 0, 255, 27],
      [4, 1, 0, 0, 0, 0, 255, 227],
      [4, 1, 0, 0, 0, 0, 255, 233],
      [4, 0, 0, 0, 0, 0, 255, 227],
      [4, 0, 0, 0, 0, 0, 255, 233],
    ],
  });
});
