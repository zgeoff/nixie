import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startAPIHost } from './start-api-host.ts';
import { openAPIHostPage } from './test-utils/open-api-host-page.ts';

async function setupTest() {
  const host = await startAPIHost({
    clock: manualClock(1_800_000_000_000),
    provider: buildScriptedProvider([]).provider,
    holdWord: 'passport',
  });

  onTestFinished(async () => {
    await host.stop();
  });

  const downloads = mkdtempSync(join(tmpdir(), 'api-testbed-downloads-'));

  onTestFinished(() => {
    rmSync(downloads, { recursive: true, force: true });
  });

  return { host, downloads, openPage: () => openAPIHostPage(host) };
}

test('it shows a sent image inline from its bytes', async () => {
  const ctx = await setupTest();

  const png = Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  );

  await ctx.host.sendCodeFile('chart.png', png, 'Seedling heights this week');

  const page = await ctx.openPage();

  await page.signIn();
  await page.waitForSelector('img[alt="chart.png"][src^="blob:"]');

  const width: unknown = await page.view.evaluate(
    'document.querySelector(\'img[alt="chart.png"]\').naturalWidth',
  );

  expect({ width, shown: await page.waitForText('chart.png · 70 B') }).toStrictEqual({
    width: 1,
    shown: expect.stringContaining('Seedling heights this week'),
  });
});

test('it downloads a file that is not an image, and never opens it in the page', async () => {
  const ctx = await setupTest();

  const html = new TextEncoder().encode('<p>garden report</p>');

  await ctx.host.sendCodeFile('report.html', html, 'The garden report');

  const page = await ctx.openPage();

  await page.signIn();

  await page.view.cdp('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: ctx.downloads,
  });

  await page.clickButton('Download report.html');

  const saved = await waitFor(() => readFileSync(join(ctx.downloads, 'report.html'), 'utf8'), {
    timeoutMs: 15_000,
    intervalMs: 100,
    label: 'the download',
  });

  const location: unknown = await page.view.evaluate('location.pathname');

  expect({ saved, location }).toStrictEqual({ saved: '<p>garden report</p>', location: '/' });
});

test('it forgets the code run as well when the owner asks after forgetting its message', async () => {
  const ctx = await setupTest();

  const png = Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  );

  const sent = await ctx.host.sendCodeFile('chart.png', png, 'Seedling heights this week');
  const page = await ctx.openPage();

  await page.signIn();
  await page.waitForSelector('img[alt="chart.png"][src^="blob:"]');
  await page.clickButton('Forget');
  await page.clickButton('Forget for good');
  await page.waitForText('A code run sent this message.');
  await page.clickButton('Forget the code run');
  await page.waitForText('The code run is forgotten');

  const read = await ctx.host.client.files
    .read({ file: sent.file })
    .catch((error: unknown) => error);

  expect(read).toMatchObject({ code: 'FILE_NOT_FOUND' });
});

test('it keeps the code run when the owner declines after forgetting its message', async () => {
  const ctx = await setupTest();

  const png = Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  );

  const sent = await ctx.host.sendCodeFile('chart.png', png, 'Seedling heights this week');
  const page = await ctx.openPage();

  await page.signIn();
  await page.clickButton('Forget');
  await page.clickButton('Forget for good');
  await page.clickButton('Keep the run');

  const shown = await page.waitForText('— forgotten');
  const kept = await ctx.host.client.files.read({ file: sent.file });

  expect({
    offered: shown.includes('A code run sent this message.'),
    bytes: kept.size,
  }).toStrictEqual({ offered: false, bytes: png.byteLength });
});
