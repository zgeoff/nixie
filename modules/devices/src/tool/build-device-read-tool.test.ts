import { expect, test } from 'bun:test';
import { startTestDevices } from '../test-utils';
import { seedWidget } from '../test-utils/seed-widget';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: ['tides.example'] } });
  const screen = await ctx.seed.screenOnDevice();

  const device = screen.deviceID;
  const stream = ctx.streams.open(device, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device);

  const target = { device, region: 'note' };

  return { ...ctx, device, stream, target, read: () => ctx.call('device.read', target) };
}

test('it returns the instance reference offline without copying page markup or images', async () => {
  const ctx = await setupTest();

  const image = 'k3v9q2m7xa';

  const seeded = await ctx.seed.image(image);
  const instance = await seedWidget(ctx, { html: '<p>Forecast</p>', images: [image] });

  await ctx.call('device.region', { ...ctx.target, instance });
  await ctx.closeStream(ctx.device, ctx.stream);

  const outcome = await ctx.read();

  expect(outcome).toMatchObject({ status: 'ok', result: { ...ctx.target, instance } });
  expect(JSON.stringify(outcome)).not.toContain(seeded.uuid);
  expect(JSON.stringify(outcome)).not.toContain('Forecast');
});

test('it returns the earlier instance after a timed overlay and null after a forget', async () => {
  const ctx = await setupTest();
  const instance = await seedWidget(ctx, { html: 'Dawn' });
  const overlay = await seedWidget(ctx, { html: 'Dusk' });

  await ctx.call('device.region', { ...ctx.target, instance });

  const layout = await ctx.readLayout(ctx.device);

  const sequence = layout?.regions[1]?.shown?.sequence;

  await ctx.call('device.region', {
    ...ctx.target,
    instance: overlay,
    minutes: 1,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool names the field then
    then: 'previous',
  });

  const current = await ctx.read();

  ctx.clock.advance(60_000);

  const previous = await ctx.read();

  await ctx.forget(sequence ?? 0);

  const blank = await ctx.read();

  expect(current).toMatchObject({ result: { instance: overlay } });
  expect(previous).toMatchObject({ result: { instance } });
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
