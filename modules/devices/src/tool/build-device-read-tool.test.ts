import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestDevices } from '../test-utils';
import { buildDeviceReadTool } from './build-device-read-tool';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: ['tides.example'] } });
  const screen = await ctx.seed.screenOnDevice();

  const device = screen.deviceID;
  const stream = ctx.streams.open(device, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device);

  const target = { device, region: 'note' };

  return { ...ctx, device, stream, target, read: () => ctx.call('device.read', target) };
}

test('it reads only the current page source even offline and marks it untrusted', async () => {
  const ctx = await setupTest();

  const image = 'k3x9m2p7qa';

  const seeded = await ctx.seed.image(image);

  await ctx.seed.package('chart.js@4.4.6', { 'chart.js': 'export default {}' });

  const content = {
    kind: 'html',
    html: '<p>Low tide</p>',
    images: [image],
    packages: ['chart.js@4.4.6'],
    fetches: [{ url: 'https://tides.example/day', refreshMinutes: 30 }],
  };

  await ctx.call('device.region', { ...ctx.target, content });
  await ctx.call('device.send_to_page', { ...ctx.target, data: 'High tide', retain: true });
  await ctx.closeStream(ctx.device, ctx.stream);

  const outcome = await ctx.read();

  invariant(outcome.status === 'ok');

  expect(outcome.result).toStrictEqual({ ...ctx.target, content });
  expect(JSON.stringify(outcome.result)).not.toContain(seeded.uuid);
  expect(buildDeviceReadTool(ctx).declaration.results['content']).toBe('untrusted');
});

test('it preserves a page image alias as declared without adding a hidden ID', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.seed.image('k3x9m2p7qa');

  const content = {
    kind: 'html',
    html: `<script>nixie.image("${seeded.uuid}")</script>`,
    images: [seeded.uuid],
  };

  await ctx.call('device.region', { ...ctx.target, content });

  const outcome = await ctx.read();

  invariant(outcome.status === 'ok');

  expect(outcome.result).toStrictEqual({ ...ctx.target, content });
});

test('it reads the current assignment after expiry and returns null after a forget', async () => {
  const ctx = await setupTest();

  const content = { kind: 'markdown', markdown: 'Sunset' };

  await ctx.call('device.region', { ...ctx.target, content });

  const layout = await ctx.readLayout(ctx.device);

  const shown = layout?.regions.find((region) => region.name === 'note')?.shown;

  invariant(shown);

  await ctx.call('device.region', {
    ...ctx.target,
    content: { kind: 'markdown', markdown: 'Sunrise' },
    minutes: 1,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool names the field then
    then: 'previous',
  });

  const current = await ctx.read();

  ctx.clock.advance(60_000);

  const previous = await ctx.read();

  await ctx.forget(shown.sequence);

  const blank = await ctx.read();

  expect(current).toMatchObject({ result: { content: { markdown: 'Sunrise' } } });
  expect(previous).toMatchObject({ result: { content } });
  expect(blank).toMatchObject({ result: { instance: null } });
});

test('it refuses an unknown device or region and a screen that is off', async () => {
  const ctx = await setupTest();
  const off = await ctx.seed.device();
  const missing = await ctx.call('device.read', { ...ctx.target, device: 'zz9plural1' });
  const dark = await ctx.call('device.read', { ...ctx.target, device: off.deviceID });
  const absent = await ctx.call('device.read', { ...ctx.target, region: 'missing' });

  expect(missing).toMatchObject({ refusalCode: 'UNKNOWN_DEVICE' });
  expect(dark).toMatchObject({ refusalCode: 'SCREEN_OFF' });
  expect(absent).toMatchObject({ refusalCode: 'UNKNOWN_REGION' });
});
