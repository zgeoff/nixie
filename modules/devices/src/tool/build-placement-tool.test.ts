import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readWidgetReferences } from '../layout/read-widget-references';
import { startTestDevices } from '../test-utils';
import { seedWidget } from '../test-utils/seed-widget';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: ['river.example'] } });
  const screen = await ctx.seed.screenOnDevice();

  const device = screen.deviceID;
  const stream = ctx.streams.open(device, { width: 800, height: 400, pixelRatio: 1 });

  await ctx.seed.layout(device);

  const call = async (tool: string, input: JSONObject) => {
    const outcome = await ctx.call(tool, input);

    invariant(outcome.status === 'ok');

    return outcome.result;
  };

  return { ...ctx, stream, run: call, device, target: { device, region: 'note' } };
}

test('it restores current inputs by reference and releases a saved placement only after removal', async () => {
  const ctx = await setupTest();

  const written = await ctx.run('widget.write', {
    name: 'River',
    files: [{ path: 'index.html', body: '<p>River</p>' }],
  });

  const widget = written['widget'];
  const revision = written['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await ctx.run('widget.publish', { widget, revision });

  const created = await ctx.run('widget.instantiate', {
    widget,
    name: 'Gauge',
    inputs: { level: 2 },
  });

  const instance = created['instance'];

  invariant(typeof instance === 'string');

  await ctx.run('device.region', { ...ctx.target, instance: 'Gauge' });

  const placed = await ctx.run('device.read', ctx.target);

  expect(placed).toStrictEqual({ ...ctx.target, instance });

  const saved = { device: ctx.device, name: 'Early' };

  await ctx.run('device.layout_save', saved);
  await ctx.run('device.region', { ...ctx.target, instance: null });

  const blank = await ctx.run('device.read', ctx.target);

  expect(blank).toStrictEqual({ ...ctx.target, instance: null });

  const savedReferences = await readWidgetReferences(ctx.log.writer.db, instance, ctx.clock.now());

  expect(savedReferences).toStrictEqual([{ ...ctx.target, layout: 'Early' }]);

  await ctx.run('widget.set_inputs', { instance, inputs: { level: 4 } });
  await ctx.run('device.layout_restore', saved);

  const restored = await ctx.readLayout(ctx.device);

  expect(restored?.regions[1]?.shown?.content).toMatchObject({
    widget: { instance, revision, inputs: { level: 4 } },
  });

  await ctx.run('device.layout_remove', saved);
  await ctx.run('device.region', { ...ctx.target, instance: null });

  const remaining = await readWidgetReferences(ctx.log.writer.db, instance, ctx.clock.now());

  expect(remaining).toStrictEqual([]);
});

test('it lets a timed placement lapse before retirement', async () => {
  const ctx = await setupTest();
  const instance = await seedWidget(ctx, { html: 'Rain' });

  await ctx.run('device.region', { ...ctx.target, instance, minutes: 1 });

  ctx.clock.advance(60_000);

  const retired = await ctx.run('widget.retire', { instance });

  expect(retired).toStrictEqual({ instance, retired: true });
});

test('it detaches a widget from an offline screen', async () => {
  const ctx = await setupTest();
  const instance = await seedWidget(ctx, { html: 'Rain' });

  await ctx.run('device.region', { ...ctx.target, instance });
  await ctx.closeStream(ctx.device, ctx.stream);

  ctx.clock.advance(61_000);

  const cleared = await ctx.run('device.region', { ...ctx.target, instance: null });

  expect(cleared).toMatchObject({ instance: null });

  const retired = await ctx.run('widget.retire', { instance });

  expect(retired).toStrictEqual({ instance, retired: true });
});

test('it refuses a device that does not exist', async () => {
  const ctx = await startTestDevices();
  const instance1 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  const outcome = await ctx.call('device.region', {
    device: 'zz9plural1',
    region: 'note',
    instance: instance1,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_DEVICE' });
});

test('it refuses a screen that is off', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.device();
  const instance2 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance2,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'SCREEN_OFF' });
});

test('it refuses a region of a device that holds no layout', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  const instance3 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance3,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_REGION' });
});

test('it refuses a region that the layout does not name', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance4 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'garden',
    instance: instance4,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_REGION' });
});

test('it fills a region with a page, and device.list shows its kind and never its markup', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance5 = await seedWidget(ctx, {
    html: '<canvas id="pond"></canvas><script>/* secret-markup */</script>',
  });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'pond',
    instance: instance5,
  });

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect([outcome, JSON.stringify(listed).includes('secret-markup')]).toStrictEqual([
    {
      status: 'ok',
      result: { device: device.deviceID, region: 'pond', instance: instance5, until: null },
    },
    false,
  ]);

  expect(listed).toMatchObject({
    devices: [{ layout: { regions: [{ name: 'pond', kind: 'html' }, {}, {}] } }],
  });
});

test('it refuses an offline device', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  const stream = ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);
  await ctx.closeStream(device.deviceID, stream);

  const instance6 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance6,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'OFFLINE' });
});

test('it answers the time a region ends when its content lasts minutes', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance7 = await seedWidget(ctx, { html: 'Bins go out **tonight**' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance7,
    minutes: 90,
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      device: device.deviceID,
      region: 'note',
      instance: instance7,
      until: '2026-11-21T09:30:00.000Z',
    },
  });
});

test('it blanks a region when its minutes pass, and leaves the others showing', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance8 = await seedWidget(ctx, { html: 'ripples' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'pond',
    instance: instance8,
    minutes: 5,
  });

  const instance9 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance9,
    minutes: 60,
  });

  const instance10 = await seedWidget(ctx, { html: '<time>08:00</time>' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'clock',
    instance: instance10,
  });

  ctx.clock.advance(10 * 60_000);

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect(listed).toMatchObject({
    devices: [
      {
        layout: {
          regions: [
            { name: 'pond', kind: null, until: null, shown: null },
            { name: 'note', kind: 'html', until: '2026-11-21T09:00:00.000Z' },
            { name: 'clock', kind: 'html', until: null },
          ],
        },
      },
    ],
  });
});

test('it shows the content a region had again when its minutes pass with then previous', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance11 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance11,
  });

  const beforeCall = await ctx.call('device.list', {});

  invariant(beforeCall.status === 'ok');

  const before = beforeCall.result;

  const instance12 = await seedWidget(ctx, { html: 'Dentist at 3' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance12,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  ctx.clock.advance(11 * 60_000);

  const afterCall = await ctx.call('device.list', {});

  invariant(afterCall.status === 'ok');

  const after = afterCall.result;

  expect(after).toStrictEqual(before);
});

test('it walks back through each content that asked for previous as its minutes pass', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance13 = await seedWidget(ctx, { html: 'first' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance13,
  });

  const firstCall = await ctx.call('device.list', {});

  invariant(firstCall.status === 'ok');

  const first = firstCall.result;

  const instance14 = await seedWidget(ctx, { html: 'second' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance14,
    minutes: 60,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  const secondCall = await ctx.call('device.list', {});

  invariant(secondCall.status === 'ok');

  const second = secondCall.result;

  const instance15 = await seedWidget(ctx, { html: 'third' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance15,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  ctx.clock.advance(11 * 60_000);

  const afterThirdCall = await ctx.call('device.list', {});

  invariant(afterThirdCall.status === 'ok');

  const afterThird = afterThirdCall.result;

  ctx.clock.advance(60 * 60_000);

  const afterSecondCall = await ctx.call('device.list', {});

  invariant(afterSecondCall.status === 'ok');

  const afterSecond = afterSecondCall.result;

  expect([afterThird, afterSecond]).toStrictEqual([second, first]);
});

test('it blanks a region when the content it covered has ended too', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance16 = await seedWidget(ctx, { html: 'first' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance16,
    minutes: 10,
  });

  const instance17 = await seedWidget(ctx, { html: 'second' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance17,
    minutes: 30,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  ctx.clock.advance(40 * 60_000);

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect(listed).toMatchObject({
    devices: [{ layout: { regions: [{}, { name: 'note', kind: null }, {}] } }],
  });
});

test('it blanks a region when the content it covered was forgotten', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance18 = await seedWidget(ctx, { html: 'first' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance18,
  });

  const first = await ctx.readLayout(device.deviceID);
  const instance19 = await seedWidget(ctx, { html: 'second' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance19,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  await ctx.removeKey(first?.regions[1]?.shown?.sequence ?? 0);

  ctx.clock.advance(11 * 60_000);

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect(listed).toMatchObject({
    devices: [{ layout: { regions: [{}, { name: 'note', kind: null }, {}] } }],
  });
});

test('it blanks a region when a forget erases its content', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance20 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance20,
  });

  const instance21 = await seedWidget(ctx, { html: '<time>08:00</time>' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'clock',
    instance: instance21,
  });

  const layout = await ctx.readLayout(device.deviceID);

  await ctx.removeKey(layout?.regions[1]?.shown?.sequence ?? 0);

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect(listed).toMatchObject({
    devices: [
      {
        layout: {
          regions: [
            { name: 'pond', kind: null },
            { name: 'note', kind: null, shown: null },
            { name: 'clock', kind: 'html' },
          ],
        },
      },
    ],
  });
});

test('it keeps the layout and the regions through a restart', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance22 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance22,
    minutes: 60,
  });

  const before = await ctx.readLayout(device.deviceID);
  const restarted = await ctx.restart();
  const after = await restarted.readLayout(device.deviceID);
  const listed = await restarted.call('device.list', {});

  expect(after).toStrictEqual(before);

  expect(after?.regions[1]).toMatchObject({
    name: 'note',
    shown: { untilMs: Date.parse('2026-11-21T09:00:00.000Z') },
  });

  expect(listed).toMatchObject({
    status: 'ok',
    result: { devices: [{ online: false, layout: { regions: [{}, { kind: 'html' }, {}] } }] },
  });
});

test('it keeps counting the minutes of a region while a show covers the layout', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance23 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance23,
    minutes: 5,
  });

  await ctx.call('device.show', {
    device: device.deviceID,
    content: { kind: 'markdown', text: '# Saturday' },
    minutes: 60,
  });

  ctx.clock.advance(10 * 60_000);

  const listedCall = await ctx.call('device.list', {});

  invariant(listedCall.status === 'ok');

  const listed = listedCall.result;

  expect(listed).toMatchObject({
    devices: [
      {
        showing: { kind: 'markdown' },
        layout: { regions: [{}, { name: 'note', kind: null }, {}] },
      },
    ],
  });
});

test('it fails a call for a region when the layout was cleared before the call ran', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance24 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance24,
  });

  await ctx.call('device.layout', { device: device.deviceID, clear: true });

  const instance25 = await seedWidget(ctx, { html: 'Dentist at 3' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance25,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_REGION' });
});

test('it fails a call for a region that a new layout dropped', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  await ctx.call('device.layout', {
    device: device.deviceID,
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [{ name: 'pond', column: 1, row: 1 }],
  });

  const instance26 = await seedWidget(ctx, { html: 'Dentist at 3' });

  const outcome = await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance26,
  });

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'UNKNOWN_REGION' });
});

test('it blanks a region whose forgotten update asked for previous, before and after its minutes pass', async () => {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance27 = await seedWidget(ctx, { html: 'base' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance27,
  });

  const instance28 = await seedWidget(ctx, { html: 'second' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance28,
    minutes: 10,
    // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
    then: 'previous',
  });

  const second = await ctx.readLayout(device.deviceID);

  await ctx.removeKey(second?.regions[1]?.shown?.sequence ?? 0);

  const beforeExpiry = await ctx.readLayout(device.deviceID);

  ctx.clock.advance(11 * 60_000);

  const afterExpiry = await ctx.readLayout(device.deviceID);

  expect([beforeExpiry?.regions[1]?.shown, afterExpiry?.regions[1]?.shown]).toStrictEqual([
    null,
    null,
  ]);
});
