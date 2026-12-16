import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webBuildFolder } from '@heynixie/web';
import { waitFor } from '@zgeoff/testing';
import { buildSyntheticModel } from './build-synthetic-model.ts';
import { startWebHost } from './start-web-host.ts';

test('it streams nixie reply under the owner message', async () => {
  const ctx = await setupTest();

  await ctx.signIn();
  await ctx.send('Which bed gets the tomatoes?');

  const shown = await ctx.waitForText('only reads your words back');

  expect(shown).toInclude('You wrote: Which bed gets the tomatoes?');
});

test('it runs a held call once the owner approves it in Approvals', async () => {
  const ctx = await setupTest();

  await ctx.signIn();
  await ctx.send('note: compost rota for approval');
  await ctx.waitForText('1 call waits for your approval.');
  await ctx.view.click('a[href="/approvals"]');
  await ctx.waitForText('notebook.write');
  await ctx.view.click('button[name=approve]');

  const shown = await ctx.waitForText('Approved. nixie ran it.');

  expect(shown).not.toInclude('Nothing waits for your approval.');
});

test('it shows a reply sent after nixie restarts under the open page', async () => {
  const ctx = await setupTest();

  await ctx.signIn();
  await ctx.send('Before the restart');
  await ctx.waitForText('You wrote: Before the restart');
  await ctx.host.restart();
  await ctx.send('After the restart');

  const shown = await ctx.waitForText('You wrote: After the restart', 30_000);

  expect(shown).toInclude('You wrote: Before the restart');
});

test('it asks for the token again when nixie refuses it', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.host.url}/`);
  await ctx.waitForSelector('input[type=password]');
  await ctx.view.click('input[type=password]');
  await ctx.view.type('a-token-nixie-never-issued');
  await ctx.view.press('Enter');

  const shown = await ctx.waitForText('nixie refused that token');

  expect(shown).toInclude('Sign in to nixie');
});

async function setupTest() {
  const outFolder = mkdtempSync(join(tmpdir(), 'web-client-build-'));

  onTestFinished(() => {
    rmSync(outFolder, { recursive: true, force: true });
  });

  const build = Bun.spawnSync(
    ['bun', 'x', 'vite', 'build', '--outDir', outFolder, '--emptyOutDir', '--logLevel', 'error'],
    {
      cwd: join(webBuildFolder, '..'),
    },
  );

  expect(build.exitCode).toBe(0);

  const host = await startWebHost({
    provider: buildSyntheticModel({ wordDelayMs: 5 }),
    webFolder: outFolder,
    holdWord: 'approval',
    port: 0,
  });

  onTestFinished(async () => {
    await host.stop();
  });

  const view = new Bun.WebView({ backend: 'chrome', width: 1280, height: 860 });

  onTestFinished(() => {
    view.close();
  });

  const readText = async (): Promise<string> => {
    const shown: unknown = await view.evaluate('document.body.innerText');

    return String(shown);
  };

  const waitForText = (text: string, timeoutMs = 15_000): Promise<string> =>
    waitFor(
      async () => {
        const shown = await readText();

        expect(shown).toInclude(text);

        return shown;
      },
      { timeoutMs, intervalMs: 100, label: text },
    );

  const waitForSelector = (selector: string): Promise<void> =>
    waitFor(
      async () => {
        const isShown: unknown = await view.evaluate(
          `document.querySelector(${JSON.stringify(selector)}) !== null`,
        );

        expect(isShown).toBe(true);
      },
      { timeoutMs: 15_000, intervalMs: 100, label: selector },
    );

  return {
    host,
    view,
    waitForText,
    waitForSelector,
    signIn: async () => {
      await view.navigate(`${host.url}/`);

      await waitForSelector('input[type=password]');

      await view.click('input[type=password]');
      await view.type(host.token);
      await view.press('Enter');

      await waitForSelector('textarea');
    },
    send: async (text: string) => {
      await view.click('textarea');
      await view.type(text);
      await view.press('Enter');
    },
  };
}
