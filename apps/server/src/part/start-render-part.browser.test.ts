import { expect, onTestFinished, test } from 'bun:test';
import { startTestDevices } from '@heynixie/devices/test-utils';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildMockRenderRequest, readPNGSize, startLoopbackProbe } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import { createSandboxAdapter } from '../sandbox/create-sandbox-adapter';
import { buildCleanup } from '../server/build-cleanup';
import { startRenderPart } from './start-render-part';

// The preview runs through the real render guest, which serves the page's frame to its browser.
// Chrome's picture holds no alpha channel, so a Chrome view decodes it.
async function setupTest() {
  const cleanup = buildCleanup();

  // onTestFinished runs its callbacks first in, first out, so the sandboxes stop while the
  // recorder's writer still runs
  onTestFinished(() => cleanup.stop());

  const testRecorder = await setupTestRecorder();

  const adapter = createSandboxAdapter({
    recorder: testRecorder.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: testRecorder.log.writer.dataDir,
    hostEnv: {},
  });

  const render = await startRenderPart({
    options: { images: { render: { name: 'render', ref: 'render' } }, cleanup },
    adapter,
  });

  invariant(render !== null);

  const devices = await startTestDevices({ preview: { draw: render.draw, timeZone: 'UTC' } });

  const decoder = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    decoder.close();
  });

  await decoder.navigate('about:blank');

  return {
    render,
    devices,
    probeSandboxGone: async () => {
      const left = await testRecorder.recorder.list('process', 'device_render');

      return left.length === 0;
    },

    // the colour of the middle pixel of a PNG, as red, green, blue and alpha
    readMiddleColour: (png: Uint8Array): Promise<unknown> => {
      const encoded = Buffer.from(png).toString('base64');

      return decoder.evaluate(`(async () => {
        const blob = await (await fetch('data:image/png;base64,${encoded}')).blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return Array.from(context.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data);
      })()`);
    },
  };
}

test('it draws a preview of a device of 1872 by 1404 pixels at a pixel ratio of 2 for the model', async () => {
  const ctx = await setupTest();
  const device = await ctx.devices.seed.screenOnDevice();

  ctx.devices.streams.open(device.deviceID, { width: 1872, height: 1404, pixelRatio: 2 });

  await ctx.devices.call('device.layout', {
    device: device.deviceID,
    columns: ['1fr', '1fr'],
    rows: ['1fr'],
    regions: [
      { name: 'note', column: 1, row: 1, background: 'teal' },
      { name: 'clock', column: 2, row: 1 },
    ],
  });

  await ctx.devices.call('device.region', {
    device: device.deviceID,
    region: 'note',
    content: { kind: 'markdown', markdown: 'Bins go out tonight' },
  });

  const outcome = await ctx.devices.call('device.preview', { device: device.deviceID });

  await waitForCondition(ctx.probeSandboxGone);

  const picture = outcome.status === 'ok' ? outcome.images?.[0] : undefined;

  expect({
    result: outcome.status === 'ok' ? outcome.result : null,
    size: picture === undefined ? null : readPNGSize(picture.bytes),
  }).toStrictEqual({
    result: {
      device: device.deviceID,
      width: 1872,
      height: 1404,
      pixelRatio: 2,
      errors: [],
      picture: 'shown',
    },
    size: { width: 1872, height: 1404 },
  });
});

// A preview of 8000 by 6000 pixels took up to 5.3 s on CI, so each row is larger than any real
// screen in one direction only.
test.each([
  { width: 8000, height: 600 },
  { width: 600, height: 8000 },
])('it draws a picture of a device of $width by $height pixels', async (row) => {
  const ctx = await setupTest();
  const device = await ctx.devices.seed.screenOnDevice();

  ctx.devices.streams.open(device.deviceID, { ...row, pixelRatio: 2 });

  const outcome = await ctx.devices.call('device.preview', { device: device.deviceID });

  const picture = outcome.status === 'ok' ? outcome.images?.[0] : undefined;

  expect({
    result: outcome.status === 'ok' ? outcome.result : null,
    size: picture === undefined ? null : readPNGSize(picture.bytes),
  }).toStrictEqual({
    result: {
      device: device.deviceID,
      width: row.width,
      height: row.height,
      pixelRatio: 2,
      errors: [],
      picture: 'shown',
    },
    size: { width: row.width, height: row.height },
  });
});

test('it draws a render at the exact pixel size of a device of an odd width', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.render.draw(
    buildMockRenderRequest({ width: 1873, height: 1404, pixelRatio: 2 }),
  );

  const size = outcome.kind === 'picture' ? readPNGSize(outcome.png) : outcome;

  expect(size).toStrictEqual({ width: 1873, height: 1404 });
});

test('it makes no network request for a page that asks for a URL of its own', async () => {
  const ctx = await setupTest();

  const probe = startLoopbackProbe();

  onTestFinished(() => {
    probe.stop();
  });

  const script = `fetch(${JSON.stringify(probe.url)}).catch(() => {}).finally(() => { window.__nixieReady = true; });`;

  const outcome = await ctx.render.draw(buildMockRenderRequest({ script }));

  const refused = outcome.kind === 'picture' ? outcome.refused : null;

  expect({ hits: probe.hits, refused }).toStrictEqual({ hits: [], refused: [probe.url] });
});

test('it draws the page a region holds in the preview, with its retained message from the bridge', async () => {
  const ctx = await setupTest();
  const device = await ctx.devices.seed.screenOnDevice();

  ctx.devices.streams.open(device.deviceID, { width: 400, height: 300, pixelRatio: 1 });

  await ctx.devices.call('device.layout', {
    device: device.deviceID,
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [{ name: 'pond', column: 1, row: 1 }],
  });

  await ctx.devices.call('device.region', {
    device: device.deviceID,
    region: 'pond',
    content: {
      kind: 'html',
      html: '<script>nixie.onMessage((data) => { document.documentElement.style.background = data.fill; });</script>',
    },
  });

  await ctx.devices.call('device.send_to_page', {
    device: device.deviceID,
    region: 'pond',
    data: { fill: 'rgb(255, 0, 0)' },
    retain: true,
  });

  const outcome = await ctx.devices.call('device.preview', { device: device.deviceID });

  const picture = outcome.status === 'ok' ? outcome.images?.[0] : undefined;

  invariant(picture !== undefined);

  const colour = await ctx.readMiddleColour(picture.bytes);

  expect(colour).toStrictEqual([255, 0, 0, 255]);
});
