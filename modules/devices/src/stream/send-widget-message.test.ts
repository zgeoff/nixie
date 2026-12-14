import { expect, test } from 'bun:test';
import type { RecordInput, WriteTransaction } from '@heynixie/log/records';
import { readRecords, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { answerPageRequest } from '../api/answer-page-request';
import { readPageFrame } from '../page/read-page-frame';
import { readWidgetAsset } from '../page/read-widget-asset';
import { recordPageEvent } from '../page/record-page-event';
import { startTestDevices } from '../test-utils';
import { seedWidgetPlacement } from '../test-utils/seed-widget-placement';
import { followDevice } from './follow-device';

async function setupTest() {
  const ctx = await startTestDevices();

  const source = { ...ctx, nowMs: ctx.clock.now(), readProjects: () => ctx.projects };

  const sink = {
    ...ctx,
    thread: 'conversation',
    writeEvent: async (tx: WriteTransaction, input: RecordInput) => {
      await writeRecordsInTransaction(tx, ctx.log, [input]);
    },
    onDrop: () => {},
  };

  return {
    ...ctx,
    source,
    sink,
    request: (path: string) =>
      answerPageRequest(
        ctx.streams,
        source,
        new Request(`https://panel.test/rpc/device/frames/${path}`),
      ),
    readEvents: () => readRecords(ctx.log, { afterSequence: 0, kinds: ['device.page_event'] }),
  };
}

test('it asks an older client to refresh instead of serving a widget it cannot update', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<output>Monday</output>',
  });

  const reply = await ctx.request(placed.ticket);
  const html = await reply?.text();

  expect(html).toContain('Refresh this device to display widgets.');
  expect(html).not.toContain('Monday');
});

test('it serves a widget and its local script to a client that can update inputs', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<script src="./board.js"></script>',
    inputs: { day: 'Monday' },
    files: [{ path: 'board.js', body: 'console.log(nixie.inputs.day)' }],
  });

  const reply = await ctx.request(`${placed.ticket}/index.html?entry`);
  const html = await reply?.text();
  const asset = await ctx.request(`${placed.ticket}/board.js`);
  const script = await asset?.text();

  expect(html).toContain('Monday');
  expect(script).toBe('console.log(nixie.inputs.day)');
  expect(asset?.headers.get('cache-control')).toBe('private, no-store');
});

test('it sends once per connected placement', async () => {
  const ctx = await setupTest();
  const placed = await seedWidgetPlacement(ctx, { region: 'pond', html: '<output></output>' });

  await ctx.call('device.region', {
    device: placed.device.deviceID,
    region: 'note',
    instance: placed.instance,
  });

  const result = await ctx.call('widget.send', {
    instance: placed.instance,
    data: { flash: true },
  });

  expect(result).toMatchObject({ status: 'ok', result: { sent: 2 } });

  expect(
    placed.stream.readMessages().map((message) => [message.region, message.data]),
  ).toStrictEqual([
    ['pond', { flash: true }],
    ['note', { flash: true }],
  ]);
});

test('it starts a fresh stream with no messages from an earlier connection', async () => {
  const ctx = await setupTest();
  const placed = await seedWidgetPlacement(ctx, { region: 'pond', html: '<output></output>' });

  await ctx.call('widget.send', { instance: placed.instance, data: { flash: true } });

  placed.stream.close();

  const reconnected = ctx.streams.open(placed.device.deviceID, {
    width: 640,
    height: 480,
    pixelRatio: 1,
  });

  expect(reconnected.readMessages()).toStrictEqual([]);
});

test('it sends to both displays of an instance and leaves another copy alone', async () => {
  const ctx = await setupTest();
  const placed = await seedWidgetPlacement(ctx, { region: 'pond', html: '<output></output>' });
  const other = await ctx.seed.screenOnDevice({ name: 'Window' });

  const stream = ctx.streams.open(other.deviceID, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(other.deviceID);

  const created = await ctx.call('widget.instantiate', {
    widget: placed.widget,
    name: 'Evening',
    inputs: { day: 'Friday' },
  });

  invariant(created.status === 'ok');

  const independent = created.result['instance'];

  invariant(typeof independent === 'string');

  await ctx.call('device.region', {
    device: other.deviceID,
    region: 'pond',
    instance: placed.instance,
  });

  await ctx.call('device.region', {
    device: other.deviceID,
    region: 'note',
    instance: independent,
  });

  const sent = await ctx.call('widget.send', { instance: placed.instance, data: 'flash' });

  expect(sent).toMatchObject({ status: 'ok', result: { sent: 2 } });
  expect(placed.stream.readMessages().map((message) => message.region)).toStrictEqual(['pond']);
  expect(stream.readMessages().map((message) => message.region)).toStrictEqual(['pond']);
});

test('it skips a disconnected placement even before the offline grace expires', async () => {
  const ctx = await setupTest();
  const placed = await seedWidgetPlacement(ctx, { region: 'pond', html: '<output></output>' });

  placed.stream.close();

  const result = await ctx.call('widget.send', { instance: placed.instance, data: 'wake' });

  expect(result).toMatchObject({ status: 'ok', result: { sent: 0 } });
});

test('it serves the published file and initial inputs under the same ticket', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<script src="./board.js"></script>',
    files: [{ path: 'board.js', body: 'console.log(nixie.inputs.day)' }],
    inputs: { day: 'Monday' },
  });

  const frame = await readPageFrame(ctx.source, placed.ticket, 'https://panel.test', 'index.html');
  const file = await readWidgetAsset(ctx.source, placed.ticket, 'board.js');

  expect(frame?.document).toContain('Monday');
  expect(new TextDecoder().decode(file?.bytes)).toBe('console.log(nixie.inputs.day)');
});

test('it updates the full inputs without replacing the frame', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<output></output>',
    inputs: { day: 'Monday' },
  });

  const events = followDevice({
    ...ctx,
    deviceID: placed.device.deviceID,
    pixels: { width: 640, height: 480, pixelRatio: 1 },
  });

  await events.next();

  const before = await events.next();

  invariant(before.value?.kind === 'layout');

  const initial = before.value.layout?.regions.at(0)?.content;

  invariant(initial?.kind === 'html');

  await ctx.call('widget.set_inputs', { instance: placed.instance, inputs: { tide: 'high' } });

  const next = await events.next();

  await events.return();

  invariant(next.value?.kind === 'layout');

  const updated = next.value.layout?.regions.at(0)?.content;

  invariant(initial.page && updated?.kind === 'html' && updated.page);

  expect(updated.page.inputKey).not.toBe(initial.page.inputKey);

  expect(updated).toStrictEqual({
    ...initial,
    page: { id: initial.page.id, inputKey: updated.page.inputKey },
    inputs: { day: 'Monday', tide: 'high' },
  });
});

test('it refuses invalid event data before writing a wake', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<output></output>',
    events: { select: { type: 'number' } },
  });

  const result = await recordPageEvent(ctx.sink, placed.device, {
    region: 'pond',
    shown: placed.shown,
    name: 'select',
    data: 'one',
    wake: true,
  });

  const events = await ctx.readEvents();

  expect(result).toBe('dropped');
  expect(events).toStrictEqual([]);
});

test('it adds the current placement identity to a valid event', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<output></output>',
    events: { select: { type: 'number' } },
  });

  await recordPageEvent(ctx.sink, placed.device, {
    region: 'pond',
    shown: placed.shown,
    name: 'select',
    data: 1,
    wake: true,
  });

  const events = await ctx.readEvents();

  expect(events.map((entry) => entry.record.payload)).toStrictEqual([
    {
      device: placed.device.deviceID,
      deviceName: 'desk panel',
      region: 'pond',
      shown: placed.shown,
      instance: placed.instance,
      revision: placed.revision,
      wake: true,
      name: 'select',
    },
  ]);
});

test('it rejects the previous revision’s ticket and late events after a publish', async () => {
  const ctx = await setupTest();

  const placed = await seedWidgetPlacement(ctx, {
    region: 'pond',
    html: '<script src="./board.js"></script>',
    files: [{ path: 'board.js', body: 'console.log(1)' }],
  });

  const edited = await ctx.call('widget.edit', {
    widget: placed.widget,
    revision: placed.revision,
    changes: [{ put: 'board.js', body: 'console.log(2)' }],
  });

  invariant(edited.status === 'ok');

  const revision = edited.result['revision'];

  invariant(typeof revision === 'string');

  await ctx.call('widget.publish', { widget: placed.widget, revision });

  const asset = await readWidgetAsset(ctx.source, placed.ticket, 'board.js');

  const event = await recordPageEvent(ctx.sink, placed.device, {
    region: 'pond',
    shown: placed.shown,
    name: 'select',
    data: 2,
    wake: true,
  });

  expect({ asset, event }).toStrictEqual({ asset: null, event: 'stale' });
});
