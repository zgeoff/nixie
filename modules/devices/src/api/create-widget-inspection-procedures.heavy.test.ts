import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { makeDeviceToolCaller } from '../test-utils/make-device-tool-caller';
import { seedLayout } from '../test-utils/seed-layout';
import { seedScreenOnDevice } from '../test-utils/seed-screen-on-device';
import { startTestDevicesAPI } from '../test-utils/start-test-devices-api';

async function setupTest() {
  const api = await startTestDevicesAPI();
  const browser = await createDeviceSession(api.context, 'Desk');

  const client = buildTestClient(api.url, browser.token);

  const options = {
    log: api.context.log,
    readProjects: () => api.projects,
    definitions: api.context.definitions,
    clock: api.context.clock,
    streams: api.streams,
    readCallSession: () => Promise.resolve(null),
  };

  const invoke = makeDeviceToolCaller(options);

  const call = async (tool: string, input: JSONObject) => {
    const result = await invoke(tool, input);

    invariant(result.status === 'ok' && result.refusalCode === undefined);

    return result.result;
  };

  return { api, client, options, call };
}

test('it lists active projects including unpublished drafts but omits retired projects', async () => {
  const ctx = await setupTest();

  const draft = await ctx.call('widget.write', {
    name: 'Gauge',
    files: [{ path: 'index.html', body: 'Rain' }],
  });

  const hidden = await ctx.call('widget.write', {
    name: 'Light',
    files: [{ path: 'index.html', body: 'Sun' }],
  });

  const widget = hidden['widget'];
  const active = draft['widget'];

  invariant(typeof widget === 'string' && typeof active === 'string');

  await ctx.call('widget.retire', { widget });

  const result = await ctx.client.devices.listWidgets();

  expect(result).toStrictEqual({ widgets: [{ widget: active, name: 'Gauge' }] });
});

test('it describes the live revision and shows current inputs, screen and saved layout by name', async () => {
  const ctx = await setupTest();
  const screen = await seedScreenOnDevice(ctx.api.context, { name: 'Workshop' });

  const device = screen.deviceID;

  ctx.api.streams.open(device, { width: 800, height: 600, pixelRatio: 1 });

  await seedLayout(ctx.options, device);

  const written = await ctx.call('widget.write', {
    name: 'Gauge',
    description: 'Rain level',
    files: [{ path: 'index.html', body: 'Rain' }],
  });

  const widget = written['widget'];
  const revision = written['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await ctx.call('widget.publish', { widget, revision });

  const created = await ctx.call('widget.instantiate', {
    widget,
    name: 'Roof',
    inputs: { level: 3 },
  });

  const instance = created['instance'];

  invariant(typeof instance === 'string');

  await ctx.call('device.region', { device, region: 'pond', instance });
  await ctx.call('device.layout_save', { device, name: 'Day' });

  const edited = await ctx.call('widget.edit', {
    widget,
    revision,
    changes: [{ put: 'index.html', body: 'Changed' }],
  });

  const draft = edited['revision'];

  invariant(typeof draft === 'string');

  const result = await ctx.client.devices.readWidget({ widget });

  expect(result).toStrictEqual({
    widget,
    name: 'Gauge',
    description: 'Rain level',
    draft,
    published: revision,
    revision,
    files: [{ path: 'index.html', mediaType: 'text/html', size: 4, text: true }],
    instances: [
      {
        instance,
        name: 'Roof',
        inputs: { level: 3 },
        placements: [
          { device: 'Workshop', region: 'pond', layout: null },
          { device: 'Workshop', region: 'pond', layout: 'Day' },
        ],
      },
    ],
  });
});

test('it reads a distinct current draft when a publication exists', async () => {
  const ctx = await setupTest();

  const first = await ctx.call('widget.write', {
    name: 'Sky',
    files: [{ path: 'index.html', body: 'Sky' }],
  });

  const widget = first['widget'];
  const published = first['revision'];

  invariant(typeof widget === 'string' && typeof published === 'string');

  await ctx.call('widget.publish', { widget, revision: published });

  const edit = await ctx.call('widget.edit', {
    widget,
    revision: published,
    changes: [{ metadata: { description: 'Forecast' } }],
  });

  const revision = edit['revision'];

  invariant(typeof revision === 'string');

  const draft = await ctx.client.devices.readWidget({ widget, revision });

  expect(draft).toMatchObject({ description: 'Forecast', revision, published, draft: revision });
});

test('it reads the exact draft source', async () => {
  const ctx = await setupTest();

  const written = await ctx.call('widget.write', {
    name: 'Panel',
    files: [
      { path: 'index.html', body: 'First' },
      { path: 'icon.png', body: 'Image' },
    ],
  });

  const widget = written['widget'];
  const old = written['revision'];

  invariant(typeof widget === 'string' && typeof old === 'string');

  const edited = await ctx.call('widget.edit', {
    widget,
    revision: old,
    changes: [{ put: 'index.html', body: '<script>show()</script>' }],
  });

  const revision = edited['revision'];

  invariant(typeof revision === 'string');

  const result = await ctx.client.devices.readWidgetSource({
    widget,
    revision,
    path: 'index.html',
  });

  expect(result).toStrictEqual({ body: '<script>show()</script>' });
});

test.each(['binary', 'stale file', 'stale revision'])('it refuses a %s request', async (reason) => {
  const ctx = await setupTest();

  const first = await ctx.call('widget.write', {
    name: 'Panel',
    files: [
      { path: 'index.html', body: 'First' },
      { path: 'icon.png', body: 'Image' },
    ],
  });

  const widget = first['widget'];
  const old = first['revision'];

  invariant(typeof widget === 'string' && typeof old === 'string');

  const edited = await ctx.call('widget.edit', {
    widget,
    revision: old,
    changes: [{ put: 'index.html', body: 'Updated' }],
  });

  const revision = edited['revision'];

  invariant(typeof revision === 'string');

  const request =
    reason === 'binary'
      ? { widget, revision, path: 'icon.png' }
      : { widget, revision: old, path: 'index.html' };

  const result =
    reason === 'stale revision'
      ? ctx.client.devices.readWidget({ widget, revision: old })
      : ctx.client.devices.readWidgetSource(request);

  await result.catch(() => {});

  await expect(result).rejects.toMatchObject({ code: 'STALE' });
});

test('it refuses a standalone screen on all inspection calls', async () => {
  const ctx = await setupTest();

  const issued = await ctx.client.sessions.issueCode({
    scope: 'device',
    clientActionID: crypto.randomUUID(),
  });

  const session = await buildTestClient(ctx.api.url).sessions.enrol({
    code: issued.code,
    tokenDelivery: 'bearer',
    deviceName: 'Frame',
    clientActionID: crypto.randomUUID(),
  });

  invariant(typeof session.token === 'string');

  const screen = buildTestClient(ctx.api.url, session.token);
  const list = screen.devices.listWidgets();
  const detail = screen.devices.readWidget({ widget: 'panel' });

  const source = screen.devices.readWidgetSource({
    widget: 'panel',
    revision: 'first',
    path: 'index.html',
  });

  await Promise.allSettled([list, detail, source]);

  await expect(list).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(detail).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(source).rejects.toMatchObject({ code: 'FORBIDDEN' });
});
