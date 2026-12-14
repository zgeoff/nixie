import { expect, test } from 'bun:test';
import type { JSONObject, RecordInput, WriteTransaction } from '@heynixie/log/records';
import { readRecords, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { answerPageRequest } from '../api/answer-page-request';
import { readPageFrame } from '../page/read-page-frame';
import { readWidgetAsset } from '../page/read-widget-asset';
import { recordPageEvent } from '../page/record-page-event';
import { startTestDevices } from '../test-utils';
import { followDevice } from './follow-device';

async function setupTest() {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  const stream = ctx.streams.open(device.deviceID, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const call = async (name: string, input: JSONObject) => {
    const outcome = await ctx.call(name, input);

    invariant(outcome.status === 'ok', name);

    const result = outcome.result;

    invariant(!('refused' in result), JSON.stringify(result));

    return result;
  };

  const written = await call('widget.write', {
    name: 'Panel',
    events: { select: { type: 'number' } },
    files: [
      { path: 'index.html', body: '<script src="./board.js"></script>' },
      { path: 'board.js', body: 'console.log(nixie.inputs.day)' },
    ],
  });

  const widget = written['widget'];
  const revision = written['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await call('widget.publish', { widget, revision });

  const created = await call('widget.instantiate', {
    widget,
    name: 'Morning',
    inputs: { day: 'Monday' },
  });

  const instance = created['instance'];

  invariant(typeof instance === 'string');

  const place = (region: string) =>
    call('device.region', { device: device.deviceID, region, instance });

  await place('pond');

  const layout = await ctx.readLayout(device.deviceID);

  const shown = layout?.regions.at(0)?.shown?.shownID;

  invariant(shown);

  const ticket = ctx.streams.tickets.issue(device.deviceID, 'pond', shown, []).frame;
  const source = { log: ctx.log, nowMs: ctx.clock.now(), streams: ctx.streams };

  const current = await ctx.readDevice(device.identityID);

  invariant(current);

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
    stream,
    device,
    call,
    widget,
    revision,
    instance,
    place,
    shown,
    ticket,
    request: (path: string) =>
      answerPageRequest(
        ctx.streams,
        ctx,
        new Request(
          `https://panel.test/rpc/device/frames/${ticket}${path === '' ? '' : `/${path}`}`,
        ),
      ),
    readFile: () => readWidgetAsset(source, ticket, 'board.js'),
    readFrame: () => readPageFrame(source, ticket, 'https://panel.test', 'index.html'),
    sendEvent: (data: number | string) =>
      recordPageEvent(sink, current, { region: 'pond', shown, name: 'select', data, wake: true }),
    readEvents: () => readRecords(ctx.log, { afterSequence: 0, kinds: ['device.page_event'] }),
  };
}

test('it asks an older client to refresh instead of serving a widget it cannot update', async () => {
  const ctx = await setupTest();
  const reply = await ctx.request('');
  const html = await reply?.text();

  expect(html).toContain('Refresh this device to display widgets.');
  expect(html).not.toContain('Monday');
});

test('it serves a widget and its local script to a client that can update inputs', async () => {
  const ctx = await setupTest();
  const reply = await ctx.request('index.html?entry');
  const html = await reply?.text();
  const asset = await ctx.request('board.js');
  const script = await asset?.text();

  expect(html).toContain('Monday');
  expect(script).toBe('console.log(nixie.inputs.day)');
  expect(asset?.headers.get('cache-control')).toBe('private, no-store');
});

test('it sends once per connected placement and never retains a widget message', async () => {
  const ctx = await setupTest();

  await ctx.place('note');

  const result = await ctx.call('widget.send', { instance: ctx.instance, data: { flash: true } });

  expect(result).toStrictEqual({ sent: 2 });

  expect(
    ctx.stream.readMessages().map((message) => [message.region, message.retain, message.data]),
  ).toStrictEqual([
    ['pond', false, { flash: true }],
    ['note', false, { flash: true }],
  ]);

  ctx.stream.close();

  const reconnected = ctx.streams.open(ctx.device.deviceID, {
    width: 640,
    height: 480,
    pixelRatio: 1,
  });

  expect(reconnected.readMessages()).toStrictEqual([]);
});

test('it sends to both displays of an instance and leaves another copy alone', async () => {
  const ctx = await setupTest();
  const other = await ctx.seed.screenOnDevice({ name: 'Window' });

  const stream = ctx.streams.open(other.deviceID, { width: 640, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(other.deviceID);

  const created = await ctx.call('widget.instantiate', {
    widget: ctx.widget,
    name: 'Evening',
    inputs: { day: 'Friday' },
  });

  const independent = created['instance'];

  invariant(typeof independent === 'string');

  await ctx.call('device.region', {
    device: other.deviceID,
    region: 'pond',
    instance: ctx.instance,
  });

  await ctx.call('device.region', {
    device: other.deviceID,
    region: 'note',
    instance: independent,
  });

  const sent = await ctx.call('widget.send', { instance: ctx.instance, data: 'flash' });

  expect(sent).toStrictEqual({ sent: 2 });
  expect(ctx.stream.readMessages().map((message) => message.region)).toStrictEqual(['pond']);
  expect(stream.readMessages().map((message) => message.region)).toStrictEqual(['pond']);
});

test('it skips a disconnected placement even before the offline grace expires', async () => {
  const ctx = await setupTest();

  ctx.stream.close();

  const result = await ctx.call('widget.send', { instance: ctx.instance, data: 'wake' });

  expect(result).toStrictEqual({ sent: 0 });
});

test('it serves the published file and the complete initial inputs under the same ticket', async () => {
  const ctx = await setupTest();
  const frame = await ctx.readFrame();
  const file = await ctx.readFile();

  expect(frame?.document).toContain('Monday');
  expect(new TextDecoder().decode(file?.bytes)).toBe('console.log(nixie.inputs.day)');
});

test('it updates the full inputs without replacing the frame', async () => {
  const ctx = await setupTest();

  const events = followDevice({
    ...ctx,
    deviceID: ctx.device.deviceID,
    pixels: { width: 640, height: 480, pixelRatio: 1 },
  });

  await events.next();

  const before = await events.next();

  invariant(before.value?.kind === 'layout');

  const initial = before.value.layout?.regions.at(0)?.content;

  invariant(initial?.kind === 'html');

  await ctx.call('widget.set_inputs', { instance: ctx.instance, inputs: { tide: 'high' } });

  const next = await events.next();

  await events.return();

  invariant(next.value?.kind === 'layout');

  expect(next.value.layout?.regions.at(0)?.content).toStrictEqual({
    ...initial,
    inputs: { day: 'Monday', tide: 'high' },
  });
});

test('it refuses invalid event data before writing a wake', async () => {
  const ctx = await setupTest();
  const result = await ctx.sendEvent('one');
  const events = await ctx.readEvents();

  expect(result).toBe('dropped');
  expect(events).toStrictEqual([]);
});

test('it adds the current placement identity to the event itself', async () => {
  const ctx = await setupTest();

  await ctx.sendEvent(1);

  const events = await ctx.readEvents();

  expect(events.map((entry) => entry.record.payload)).toStrictEqual([
    {
      device: ctx.device.deviceID,
      deviceName: 'desk panel',
      region: 'pond',
      shown: ctx.shown,
      instance: ctx.instance,
      revision: ctx.revision,
      wake: true,
      name: 'select',
    },
  ]);
});

test('it rejects the previous revision’s ticket and late events after a publish', async () => {
  const ctx = await setupTest();

  const edited = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [{ put: 'board.js', body: 'console.log(2)' }],
  });

  const revision = edited['revision'];

  invariant(typeof revision === 'string');

  await ctx.call('widget.publish', { widget: ctx.widget, revision });

  const asset = await ctx.readFile();
  const event = await ctx.sendEvent(2);

  expect({ asset, event }).toStrictEqual({ asset: null, event: 'stale' });
});
