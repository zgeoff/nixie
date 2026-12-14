import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readWidgetReferences } from '../layout/read-widget-references';
import { startTestDevices } from '../test-utils';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: ['river.example'] } });
  const screen = await ctx.seed.screenOnDevice();

  const device = screen.deviceID;

  ctx.streams.open(device, { width: 800, height: 400, pixelRatio: 1 });

  await ctx.seed.layout(device);

  const call = async (tool: string, input: JSONObject) => {
    const outcome = await ctx.call(tool, input);

    invariant(outcome.status === 'ok');

    return outcome.result;
  };

  return { ...ctx, run: call, device, target: { device, region: 'note' } };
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

  const savedReferences = await readWidgetReferences(ctx.log.writer.db, instance);

  expect(savedReferences).toStrictEqual([{ ...ctx.target, layout: 'Early' }]);

  await ctx.run('widget.set_inputs', { instance, inputs: { level: 4 } });
  await ctx.run('device.layout_restore', saved);

  const restored = await ctx.readLayout(ctx.device);

  expect(restored?.regions[1]?.shown?.content).toMatchObject({
    widget: { instance, revision, inputs: { level: 4 } },
  });

  await ctx.run('device.layout_remove', saved);
  await ctx.run('device.region', { ...ctx.target, instance: null });

  const remaining = await readWidgetReferences(ctx.log.writer.db, instance);

  expect(remaining).toStrictEqual([]);
});
