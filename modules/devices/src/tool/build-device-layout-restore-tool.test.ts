import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { startTestDevices } from '../test-utils';
import { seedWidget } from '../test-utils/seed-widget';

async function setupTest() {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  return { ...ctx, device };
}

test('it refuses a device that does not exist', async () => {
  const ctx = await startTestDevices();

  const outcome = await ctx.call('device.layout_restore', {
    device: 'zz9plural1',
    name: 'evening',
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_DEVICE' });
});

test('it refuses a screen that is off', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.device();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  const outcome = await ctx.call('device.layout_restore', {
    device: device.deviceID,
    name: 'evening',
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'SCREEN_OFF' });
});

test('it refuses an offline device', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  const outcome = await ctx.call('device.layout_restore', {
    device: device.deviceID,
    name: 'evening',
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'OFFLINE' });
});

test('it refuses an unknown name and lists the saved names', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);
  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });
  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'morning' });

  const outcome = await ctx.call('device.layout_restore', {
    device: ctx.device.deviceID,
    name: 'noon',
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    refusalCode: 'UNKNOWN_LAYOUT',
    result: {
      refused: 'UNKNOWN_LAYOUT',
      message:
        'This device has no saved layout named noon. The saved layouts are evening, morning.',
    },
  });
});

test('it adds a fetch for each distinct source host only when the saved layout needs one', async () => {
  const ctx = await startTestDevices({ fetching: { allowedHosts: [] } });
  const screen = await ctx.seed.screenOnDevice();

  const device = screen.deviceID;

  ctx.streams.open(device, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device);
  await ctx.call('device.layout_save', { device, name: 'empty' });

  const instance = await seedWidget(ctx, {
    html: '<output></output>',
    fetches: [
      { url: 'https://market.example/open' },
      { url: 'https://market.example/close' },
      { url: 'https://weather.example/today' },
    ],
  });

  await ctx.call('device.region', { device, region: 'pond', instance });
  await ctx.call('device.layout_save', { device, name: 'reports' });

  const empty = await ctx.prepare('device.layout_restore', { device, name: 'empty' });
  const reports = await ctx.prepare('device.layout_restore', { device, name: 'reports' });

  expect([empty, reports]).toStrictEqual([
    { destinations: [] },
    { destinations: ['market.example', 'weather.example'], effects: ['write', 'fetch'] },
  ]);
});

test('it restores the grid and every region content in one call', async () => {
  const ctx = await setupTest();

  await ctx.call('device.layout', {
    device: ctx.device.deviceID,
    columns: ['1fr', '2fr'],
    rows: ['1fr'],
    regions: [
      { name: 'note', column: 1, row: 1, background: 'navy' },
      { name: 'clock', column: 2, row: 1 },
    ],
  });

  const instance1 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance1,
  });

  const instance2 = await seedWidget(ctx, { html: '<time>08:00</time>' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'clock',
    instance: instance2,
  });

  const before = await ctx.readLayout(ctx.device.deviceID);

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });

  await ctx.call('device.layout', {
    device: ctx.device.deviceID,
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [{ name: 'garden', column: 1, row: 1 }],
  });

  const instance3 = await seedWidget(ctx, { html: 'Water the pots' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'garden',
    instance: instance3,
  });

  const outcome = await ctx.call('device.layout_restore', {
    device: ctx.device.deviceID,
    name: 'evening',
  });

  const after = await ctx.readLayout(ctx.device.deviceID);

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      device: ctx.device.deviceID,
      name: 'evening',
      regions: ['note', 'clock'],
      emptied: [],
    },
  });

  expect({ columns: after?.columns, rows: after?.rows, regions: after?.regions }).toStrictEqual({
    columns: before?.columns,
    rows: before?.rows,
    regions: before?.regions,
  });
});

test('it writes a restored record with the restore', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);
  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });
  await ctx.call('device.layout_restore', { device: ctx.device.deviceID, name: 'evening' });

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['device.layout_saved', 'device.layout_restored'],
  });

  expect(records.map((found) => found.record.kind)).toStrictEqual([
    'device.layout_saved',
    'device.layout_restored',
  ]);
});

test('it leaves a region empty and names it when a forget erased its content', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);

  const instance4 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance4,
  });

  const instance5 = await seedWidget(ctx, { html: '<time>08:00</time>' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'clock',
    instance: instance5,
  });

  const saved = await ctx.readLayout(ctx.device.deviceID);

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });
  await ctx.forget(saved?.regions[1]?.shown?.sequence ?? 0);

  const outcome = await ctx.call('device.layout_restore', {
    device: ctx.device.deviceID,
    name: 'evening',
  });

  const after = await ctx.readLayout(ctx.device.deviceID);

  expect([
    outcome,
    after?.regions.map((region) => region.shown?.content.kind ?? null),
  ]).toStrictEqual([
    {
      status: 'ok',
      result: {
        device: ctx.device.deviceID,
        name: 'evening',
        regions: ['pond', 'note', 'clock'],
        emptied: ['note'],
      },
    },
    [null, null, 'html'],
  ]);
});

test('it restores a layout over a layout that holds the same region names', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);

  const instance6 = await seedWidget(ctx, { html: 'first' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance6,
  });

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });

  const instance7 = await seedWidget(ctx, { html: 'second' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance7,
  });

  await ctx.call('device.layout_restore', { device: ctx.device.deviceID, name: 'evening' });

  const after = await ctx.readLayout(ctx.device.deviceID);

  expect(after?.regions[1]?.shown?.content).toMatchObject({ kind: 'html', html: 'first' });
});

test('it saves the earlier content that shows when a newer overlay ran out, and restores it', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);

  const instance8 = await seedWidget(ctx, { html: 'base' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance8,
  });

  const instance9 = await seedWidget(ctx, { html: 'overlay' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance9,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  ctx.clock.advance(11 * 60_000);

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });

  const instance10 = await seedWidget(ctx, { html: 'later' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance10,
  });

  await ctx.call('device.layout_restore', { device: ctx.device.deviceID, name: 'evening' });

  const after = await ctx.readLayout(ctx.device.deviceID);

  expect(after?.regions[1]?.shown?.content).toMatchObject({ kind: 'html', html: 'base' });
});

test('it leaves a region blank and names it when the overlay it saved ran out', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);

  const instance11 = await seedWidget(ctx, { html: 'base' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance11,
  });

  const instance12 = await seedWidget(ctx, { html: 'overlay' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance12,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });

  ctx.clock.advance(11 * 60_000);

  const outcome = await ctx.call('device.layout_restore', {
    device: ctx.device.deviceID,
    name: 'evening',
  });

  const after = await ctx.readLayout(ctx.device.deviceID);

  expect([outcome, after?.regions[1]?.shown]).toStrictEqual([
    {
      status: 'ok',
      result: {
        device: ctx.device.deviceID,
        name: 'evening',
        regions: ['pond', 'note', 'clock'],
        emptied: ['note'],
      },
    },
    null,
  ]);
});

test('it names a region emptied when the content under an expired overlay was forgotten', async () => {
  const ctx = await setupTest();

  await ctx.seed.layout(ctx.device.deviceID);

  const instance13 = await seedWidget(ctx, { html: 'base' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance13,
  });

  const base = await ctx.readLayout(ctx.device.deviceID);
  const instance14 = await seedWidget(ctx, { html: 'overlay' });

  await ctx.call('device.region', {
    device: ctx.device.deviceID,
    region: 'note',
    instance: instance14,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  await ctx.call('device.layout_save', { device: ctx.device.deviceID, name: 'evening' });
  await ctx.forget(base?.regions[1]?.shown?.sequence ?? 0);

  ctx.clock.advance(11 * 60_000);

  const outcome = await ctx.call('device.layout_restore', {
    device: ctx.device.deviceID,
    name: 'evening',
  });

  expect(outcome).toMatchObject({ status: 'ok', result: { emptied: ['note'] } });
});
