import { expect, test } from 'bun:test';
import { seedWidgetPlacement } from './seed-widget-placement';
import { startTestDevices } from './start-test-devices';

test('it places the published instance in the requested region and issues its frame ticket', async () => {
  const ctx = await startTestDevices();
  const placed = await seedWidgetPlacement(ctx, { region: 'note', html: '<output>Blue</output>' });
  const choice = await ctx.call('device.read', { device: placed.device.deviceID, region: 'note' });

  expect(choice).toMatchObject({ status: 'ok', result: { instance: placed.instance } });

  expect(ctx.streams.tickets.read(placed.ticket)).toStrictEqual({
    kind: 'frame',
    deviceID: placed.device.deviceID,
    region: 'note',
    shown: placed.shown,
  });
});
