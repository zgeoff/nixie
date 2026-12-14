import { expect, onTestFinished, test } from 'bun:test';
import { removeKeyIDs } from '@heynixie/log/records';
import { startLineLog } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import { startTestDevices } from '../test-utils';
import { forgetWidget } from './forget-widget';
import { readWidgetPlacement } from './read-widget-placement';
import type { WidgetTables } from './types';

function setupTest() {
  return startTestDevices();
}

test('it keeps file bodies out of live layout reads and includes them when rendering a preview', async () => {
  const ctx = await setupTest();

  const asset = 'paint'.repeat(50_000);

  const created = await ctx.call('widget.write', {
    name: 'Canvas',
    files: [
      { path: 'index.html', body: '<p>Canvas</p>' },
      { path: 'sample.txt', body: asset },
    ],
  });

  invariant(created.status === 'ok');

  const widget = created.result['widget'];
  const revision = created.result['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await ctx.call('widget.publish', { widget, revision });

  const added = await ctx.call('widget.instantiate', { widget, name: 'One' });

  invariant(added.status === 'ok' && typeof added.result['instance'] === 'string');

  const id = added.result['instance'];

  const live = await readWidgetPlacement(ctx.log, id);

  const storage = await ctx.log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('device_widgets')
    .select('bundle')
    .where('widget_id', '=', widget)
    .executeTakeFirstOrThrow();

  invariant(storage.bundle);

  expect(storage.bundle.byteLength).toBeLessThan(512);
  expect(live?.content.widget?.files).toStrictEqual([]);

  const preview = await readWidgetPlacement(ctx.log, id, ctx.projects.forScope('widgets'));

  expect(preview?.content.widget?.files[0]?.base64).toBe(Buffer.from(asset).toString('base64'));

  const wrongScope = await readWidgetPlacement(ctx.log, id, ctx.projects.forScope('other'));

  expect(wrongScope).toBeNull();

  await ctx.call('widget.retire', { instance: id });
  await ctx.call('widget.retire', { widget });

  const erased = await forgetWidget(ctx.log, ctx.projects, {
    widget,
    name: 'Canvas',
    instances: [{ instance: id, name: 'One' }],
  });

  expect(erased).toStrictEqual({ status: 'forgotten' });

  const hidden = await readWidgetPlacement(ctx.log, id, ctx.projects.forScope('widgets'));

  expect(hidden).toBeNull();
});

test('it records a missing project key without logging the widget name or inputs', async () => {
  const ctx = await setupTest();

  const created = await ctx.call('widget.write', {
    name: 'Blue shoreline',
    files: [{ path: 'index.html', body: '<p>Sea</p>' }],
  });

  invariant(created.status === 'ok');

  const widget = created.result['widget'];
  const revision = created.result['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  await ctx.call('widget.publish', { widget, revision });

  const added = await ctx.call('widget.instantiate', {
    widget,
    name: 'Chart',
    inputs: { area: 'Island' },
  });

  invariant(added.status === 'ok' && typeof added.result['instance'] === 'string');

  const target = await ctx.log.writer.db
    .$extendTables<{ projects: { project_id: string; key_id: string } }>()
    .selectFrom('projects')
    .select('key_id')
    .where('project_id', '=', widget)
    .executeTakeFirstOrThrow();

  await removeKeyIDs(ctx.log, [target.key_id]);

  const lines: string[] = [];

  const logger = await startLineLog((line) => {
    lines.push(line);
  });

  onTestFinished(logger.stop);

  const live = await readWidgetPlacement(ctx.log, added.result['instance']);

  expect(live).toBeNull();

  const report = lines.join('');

  expect(report).toContain('widget.placement_unavailable');
  expect(report).toContain('missing_key');
  expect(report).not.toContain('Blue shoreline');
  expect(report).not.toContain('Island');
});
