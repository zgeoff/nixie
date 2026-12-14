import invariant from 'tiny-invariant';
import { readWidgetPlacement } from '../widget/read-widget-placement';
import type { PageSeed } from './seed-widget';
import { seedWidget } from './seed-widget';
import type { startTestDevices } from './start-test-devices';

interface PlacementSeed extends PageSeed {
  readonly region: string;
}

export async function seedWidgetPlacement(
  ctx: Awaited<ReturnType<typeof startTestDevices>>,
  page: PlacementSeed,
) {
  const screen = await ctx.seed.screenOnDevice();
  const device = await ctx.readDevice(screen.identityID);

  invariant(device);

  const stream = ctx.streams.open(device.deviceID, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance = await seedWidget(ctx, page);

  const placed = await ctx.call('device.region', {
    device: device.deviceID,
    region: page.region,
    instance,
  });

  invariant(placed.status === 'ok' && placed.result['instance'] === instance);

  const layout = await ctx.readLayout(device.deviceID);

  const shown = layout?.regions.find((region) => region.name === page.region)?.shown?.shownID;

  invariant(typeof shown === 'string');

  const placement = await readWidgetPlacement(ctx.log, instance);

  invariant(placement);

  const ticket = ctx.streams.tickets.issue(
    device.deviceID,
    page.region,
    shown,
    page.images ?? [],
  ).frame;

  return {
    device,
    stream,
    shown,
    ticket,
    instance,
    widget: placement.widget,
    revision: placement.revision,
  };
}
