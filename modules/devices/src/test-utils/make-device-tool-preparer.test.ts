import { expect, test } from 'bun:test';
import { seedWidget } from './seed-widget';
import { startTestDevices } from './start-test-devices';

test('#makeDeviceToolPreparer answers the refusal of a call to a device that does not exist', async () => {
  const ctx = await startTestDevices();
  const instance = await seedWidget(ctx, { html: '<p>Sky</p>' });

  const prepared = await ctx.prepare('device.region', {
    device: 'zz9plural1',
    region: 'note',
    instance,
  });

  expect(prepared).toMatchObject({ refusalCode: 'UNKNOWN_DEVICE' });
});

test('#makeDeviceToolPreparer fails for a tool that reads nothing before its call', async () => {
  const ctx = await startTestDevices();

  expect(() => ctx.prepare('device.list', {})).toThrow('device.list reads nothing before its call');
});
