import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';

async function setupTest() {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, 'browser-tab-storage.ts')],
    target: 'browser',
  });

  const [script] = built.outputs;

  invariant(script !== undefined, 'the storage builds to one script');

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/storage.js'
        ? new Response(script)
        : new Response(
            '<script type="module">import { browserTabStorage } from "/storage.js"; globalThis.storage = browserTabStorage; globalThis.told = 0; storage.subscribe(() => { globalThis.told += 1; });</script>',
            { headers: { 'content-type': 'text/html' } },
          ),
  });

  onTestFinished(() => server.stop(true));

  return {
    // A tab of one browser, once its storage is ready.
    openTab: async () => {
      const view = new Bun.WebView({ backend: 'chrome', width: 400, height: 300 });

      onTestFinished(() => {
        view.close();
      });

      const load = async () => {
        await view.navigate(`http://localhost:${String(server.port)}/`);

        await waitFor(async () => {
          const isReady: unknown = await view.evaluate('globalThis.storage !== undefined');

          expect(isReady).toBe(true);
        });
      };

      await load();

      return {
        load,
        run: (code: string): Promise<unknown> => view.evaluate(`(async () => { ${code} })()`),
      };
    },
  };
}

test('it keeps a text and files over a reload, and gives them to another tab', async () => {
  const ctx = await setupTest();
  const first = await ctx.openTab();
  const second = await ctx.openTab();

  await first.run(`
    Reflect.deleteProperty(Promise, 'withResolvers');
    storage.write('garden.bed', 'ferns');
    await storage.files.write('press-1', [new File(['a leaf'], 'leaf.png', { type: 'image/png' })]);
  `);

  await first.load();

  const read = `
    Reflect.deleteProperty(Promise, 'withResolvers');
    const [file] = await storage.files.read('press-1');
    return [storage.read('garden.bed'), storage.listKeys('garden.'), file.name, file.type, await file.text()];
  `;

  const reloaded = await first.run(read);
  const other = await second.run(read);
  const told = await second.run('return globalThis.told');

  expect({ reloaded, other, told }).toStrictEqual({
    reloaded: ['ferns', ['garden.bed'], 'leaf.png', 'image/png', 'a leaf'],
    other: ['ferns', ['garden.bed'], 'leaf.png', 'image/png', 'a leaf'],
    told: 1,
  });
});

test('it reads no files under an ID it removed or cleared', async () => {
  const ctx = await setupTest();
  const tab = await ctx.openTab();

  const left = await tab.run(`
    const leaf = new File(['a leaf'], 'leaf.png');
    await storage.files.write('press-1', [leaf]);
    await storage.files.write('press-2', [leaf]);
    await storage.files.remove('press-1');
    const removed = (await storage.files.read('press-1')).length;
    const kept = (await storage.files.read('press-2')).length;
    await storage.files.clear();
    return [removed, kept, (await storage.files.read('press-2')).length];
  `);

  expect(left).toStrictEqual([0, 1, 0]);
});

test('it runs work under one name in one tab at a time', async () => {
  const ctx = await setupTest();
  const first = await ctx.openTab();
  const second = await ctx.openTab();

  await first.run(`
    storage.write('order', '');
    globalThis.gate = Promise.withResolvers();
    await new Promise((begun) => {
      globalThis.work = storage.runExclusive('water', async () => {
        begun();
        await gate.promise;
        storage.write('order', storage.read('order') + 'first ');
      });
    });
  `);

  await second.run(`
    globalThis.work = storage.runExclusive('water', async () => {
      storage.write('order', storage.read('order') + 'second');
    });
  `);

  await first.run('gate.resolve(); await work;');

  const order = await second.run("await work; return storage.read('order')");

  expect(order).toBe('first second');
});
