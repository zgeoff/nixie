import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { makeDeviceToolCaller } from '../test-utils/make-device-tool-caller';
import { startTestDevicesAPI } from '../test-utils/start-test-devices-api';

async function setupTest() {
  const api = await startTestDevicesAPI();
  const browser = await createDeviceSession(api.context, 'Desk');

  const client = buildTestClient(api.url, browser.token);

  const invoke = makeDeviceToolCaller({
    log: api.context.log,
    readProjects: () => api.projects,
    definitions: api.context.definitions,
    clock: api.context.clock,
    streams: api.streams,
    readCallSession: () => Promise.resolve(null),
  });

  const call = async (tool: string, input: JSONObject) => {
    const result = await invoke(tool, input);

    invariant(result.status === 'ok');

    return result.result;
  };

  const written = await call('widget.write', {
    name: 'Tides',
    inputs: { type: 'object', properties: {} },
    files: [{ path: 'index.html', body: '<p>Sea</p>' }],
  });

  const widget = written['widget'];
  const revision = written['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await call('widget.publish', { widget, revision });

  const instanceResult = await call('widget.instantiate', { widget, name: 'Pier', inputs: {} });

  const instance = instanceResult['instance'];

  invariant(typeof instance === 'string');

  await call('widget.retire', { instance });
  await call('widget.retire', { widget });

  return {
    url: api.url,
    client,
    preview: { widget, name: 'Tides', instances: [{ instance, name: 'Pier' }] },
  };
}

test('it lists detached retired projects and their retired instances', async () => {
  const ctx = await setupTest();
  const result = await ctx.client.devices.listRetiredWidgets();

  expect(result).toStrictEqual({ widgets: [ctx.preview] });
});

test('it requires the exact set of retired instances and keeps the project on a mismatch', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.devices.forgetWidget({
    clientActionID: crypto.randomUUID(),
    preview: { ...ctx.preview, instances: [] },
  });

  await Promise.allSettled([refused]);

  await expect(refused).rejects.toMatchObject({ code: 'STALE' });

  const current = await ctx.client.devices.listRetiredWidgets();

  expect(current).toStrictEqual({ widgets: [ctx.preview] });
});

test('it starts erasure once and accepts an identical retry after the project has gone', async () => {
  const ctx = await setupTest();

  const input = { clientActionID: crypto.randomUUID(), preview: ctx.preview };

  await ctx.client.devices.forgetWidget(input);

  const result = await ctx.client.devices.forgetWidget(input);

  expect(result).toStrictEqual({ status: 'started' });

  const current = await ctx.client.devices.listRetiredWidgets();

  expect(current).toStrictEqual({ widgets: [] });
});

test('it denies a standalone screen access to project previews and erasure', async () => {
  const ctx = await setupTest();

  const issued = await ctx.client.sessions.issueCode({
    scope: 'device',
    clientActionID: crypto.randomUUID(),
  });

  const session = await buildTestClient(ctx.url).sessions.enrol({
    code: issued.code,
    tokenDelivery: 'bearer',
    deviceName: 'Wall',
    clientActionID: crypto.randomUUID(),
  });

  invariant(typeof session.token === 'string');

  const screen = buildTestClient(ctx.url, session.token);
  const list = screen.devices.listRetiredWidgets();

  const erase = screen.devices.forgetWidget({
    clientActionID: crypto.randomUUID(),
    preview: ctx.preview,
  });

  await Promise.allSettled([list, erase]);

  await expect(list).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(erase).rejects.toMatchObject({ code: 'FORBIDDEN' });

  const current = await ctx.client.devices.listRetiredWidgets();

  expect(current).toStrictEqual({ widgets: [ctx.preview] });
});

test('it refuses an action id already used to issue a code', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  await ctx.client.sessions.issueCode({ clientActionID });

  const erase = ctx.client.devices.forgetWidget({ clientActionID, preview: ctx.preview });

  await Promise.allSettled([erase]);

  await expect(erase).rejects.toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });

  const current = await ctx.client.devices.listRetiredWidgets();

  expect(current).toStrictEqual({ widgets: [ctx.preview] });
});
