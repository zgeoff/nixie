import { expect, test } from 'bun:test';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { readRecords, withWriteTransaction, writeRecords } from '@heynixie/log/records';
import type { JSONObject, LogTables } from '@heynixie/log/records';
import { buildTestErasable, buildTestErasureEffects } from '@heynixie/log/test-utils';
import { createSQLiteBlobStore, startProjects } from '@heynixie/projects';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { startTestDevices } from '../test-utils';
import { buildWidgetTools } from './build-widget-tools';
import { forgetWidget } from './forget-widget';
import { readWidgetForget } from './read-widget-forget';
import { readWidgetPlacement } from './read-widget-placement';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: ['forecast.test'] } });

  const call = async (tool: string, input: JSONObject) => {
    const response = await ctx.call(tool, input);

    invariant(response.status === 'ok');

    return response.result;
  };

  const written = await call('widget.write', {
    name: 'Forecast',
    inputs: {
      type: 'object',
      properties: { location: { type: 'string' } },
      required: ['location'],
    },
    files: [{ path: 'index.html', body: '<p>original</p>' }],
  });

  const widget = written['widget'];
  const revision = written['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  const published = await call('widget.publish', { widget, revision });

  expect(published).toMatchObject({ published: revision });

  const created = await call('widget.instantiate', {
    widget,
    name: 'Terrace',
    inputs: { location: 'garden', nested: { early: true, late: 'before' }, keep: 1 },
  });

  const instance = created['instance'];

  invariant(typeof instance === 'string');

  return { ctx, call, widget, revision, instance };
}

test('it defers all ten tools and registers them before storage starts', async () => {
  const ctx = await setupTest();

  const tools = buildWidgetTools({
    ...ctx.ctx,
    readProjects: () => {
      throw new Error('storage has not started');
    },
  });

  const registry = buildToolRegistry(tools, testToolTextValues);

  expect(registry.toolNames).toHaveLength(10);
  expect(tools.some((tool) => tool.loaded ?? false)).toBeFalse();

  const write = registry.findTool('widget.write');

  expect(
    write?.parseInput({ name: 'Chart', files: [{ path: 'index.html', body: '<p>Hi</p>' }] })
      .isValid,
  ).toBeTrue();
});

test('it prepares exactly the hosts on the specified revision and refuses the earlier draft after a replacement', async () => {
  const ctx = await setupTest();

  const initial = await ctx.ctx.prepare('widget.publish', {
    widget: ctx.widget,
    revision: ctx.revision,
  });

  expect(initial).toStrictEqual({ destinations: [] });

  const next = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [{ metadata: { sources: [{ url: 'https://forecast.test/hourly' }] } }],
  });

  invariant(typeof next['revision'] === 'string');

  const live = await ctx.ctx.prepare('widget.publish', {
    widget: ctx.widget,
    revision: next['revision'],
  });

  expect(live).toStrictEqual({ destinations: ['forecast.test'], effects: ['write', 'fetch'] });

  const stale = await ctx.ctx.prepare('widget.publish', {
    widget: ctx.widget,
    revision: ctx.revision,
  });

  expect(stale).toMatchObject({ refusalCode: 'STALE' });
});

test('it keeps a saved layout reference after clearing a screen and reloads a published instance on restart', async () => {
  const ctx = await setupTest();
  const device = await ctx.ctx.seed.screenOnDevice();

  const id = device.deviceID;

  ctx.ctx.streams.open(id, { width: 900, height: 600, pixelRatio: 1 });

  await ctx.ctx.seed.layout(id);

  const placed = await ctx.call('device.region', {
    device: id,
    region: 'pond',
    instance: 'Terrace',
  });

  expect(placed).toMatchObject({ instance: ctx.instance });

  await ctx.call('device.layout_save', { device: id, name: 'weekend' });

  const live = await ctx.call('widget.retire', { instance: ctx.instance });

  expect(live).toMatchObject({ refused: 'IN_USE' });

  await ctx.call('device.region', { device: id, region: 'pond', instance: null });

  const blocked = await ctx.call('widget.retire', { instance: ctx.instance });

  expect(blocked['placements']).toStrictEqual([{ device: id, region: 'pond', layout: 'weekend' }]);

  const next = await ctx.ctx.restart();
  const placement = await readWidgetPlacement(next.log, ctx.instance);

  expect(placement).toMatchObject({
    instance: ctx.instance,
    revision: ctx.revision,
    content: { html: '<p>original</p>' },
  });
});

test('it refuses an ambiguous text edit atomically and keeps missing assets out of publication', async () => {
  const ctx = await setupTest();

  const changed = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [
      { put: 'index.html', body: '<p>same same</p>' },
      { path: 'index.html', find: 'same', replace: 'once' },
    ],
  });

  expect(changed).toMatchObject({ refused: 'MATCH_COUNT' });

  const missing = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [{ put: 'index.html', body: '<script src="./missing.js"></script>' }],
  });

  invariant(typeof missing['revision'] === 'string');

  const blocked = await ctx.call('widget.publish', {
    widget: ctx.widget,
    revision: missing['revision'],
  });

  expect(blocked).toMatchObject({ refused: 'INVALID_PAGE' });

  const live = await readWidgetPlacement(ctx.ctx.log, ctx.instance);

  expect(live?.revision).toBe(ctx.revision);
});

test('it keeps inputs independent, replaces nested values, preserves null and validates replacements', async () => {
  const ctx = await setupTest();

  const other = await ctx.call('widget.instantiate', {
    widget: ctx.widget,
    name: 'Courtyard',
    inputs: { location: 'yard' },
  });

  const sent = await ctx.call('widget.send', { instance: 'Terrace', data: { redraw: true } });

  expect(sent).toStrictEqual({ sent: 0 });

  const updated = await ctx.call('widget.set_inputs', {
    instance: ctx.instance,
    inputs: { nested: { late: 'after' }, keep: null },
  });

  expect(updated['inputs']).toStrictEqual({
    location: 'garden',
    nested: { late: 'after' },
    keep: null,
  });

  const failed = await ctx.call('widget.set_inputs', {
    instance: ctx.instance,
    replace: true,
    inputs: {},
  });

  expect(failed).toMatchObject({ refused: 'INVALID_INPUTS' });

  const read = await ctx.call('widget.read', { instance: ctx.instance });

  expect(read['inputs']).toStrictEqual(updated['inputs']);

  invariant(typeof other['instance'] === 'string');

  const independent = await ctx.call('widget.read', { instance: other['instance'] });

  expect(independent['inputs']).toStrictEqual({ location: 'yard' });

  const replaced = await ctx.call('widget.set_inputs', {
    instance: ctx.instance,
    replace: true,
    inputs: { location: 'bay' },
  });

  expect(replaced['inputs']).toStrictEqual({ location: 'bay' });
});

test('it publishes atomically only after validating unplaced instances, supports history and restores earlier drafts', async () => {
  const ctx = await setupTest();

  const edited = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [
      { path: 'index.html', find: 'original', replace: 'new' },
      { metadata: { inputs: { type: 'object', required: ['other'] } } },
    ],
  });

  const stale = await ctx.call('widget.edit', {
    widget: ctx.widget,
    revision: ctx.revision,
    changes: [{ remove: 'index.html' }],
  });

  expect(stale).toMatchObject({ refused: 'STALE' });

  const revision = edited['revision'];

  invariant(typeof revision === 'string');

  const blocked = await ctx.call('widget.publish', { widget: ctx.widget, revision });

  expect(blocked).toMatchObject({ refused: 'INVALID_INPUTS' });
  expect(JSON.stringify(blocked)).toContain(ctx.instance);

  const live = await readWidgetPlacement(ctx.ctx.log, ctx.instance);

  expect(live?.content.html).toBe('<p>original</p>');

  const draft = await ctx.call('widget.read', { widget: ctx.widget, path: 'index.html' });

  expect(draft['body']).toBe('<p>new</p>');

  const restored = await ctx.call('widget.write', {
    widget: ctx.widget,
    revision,
    copyFrom: ctx.revision,
  });

  const history = await ctx.call('widget.read', { widget: ctx.widget, history: true });

  invariant(typeof restored['revision'] === 'string');

  expect(history['history']).toStrictEqual([restored['revision'], revision, ctx.revision]);

  const original = await ctx.call('widget.read', { widget: ctx.widget, path: 'index.html' });

  expect(original['body']).toBe('<p>original</p>');
});

test('it blocks retirement for live instances and forgets retired projects together with their instances', async () => {
  const ctx = await setupTest();
  const refusal = await ctx.call('widget.retire', { widget: ctx.widget });

  expect(refusal).toMatchObject({ refused: 'IN_USE', instances: [ctx.instance] });

  await ctx.call('widget.retire', { instance: ctx.instance });
  await ctx.call('widget.retire', { widget: ctx.widget });

  const preview = await readWidgetForget(ctx.ctx.log, ctx.widget);

  expect(preview).toMatchObject({
    widget: ctx.widget,
    instances: [{ instance: ctx.instance, name: 'Terrace' }],
  });

  invariant(preview);

  const stale = await forgetWidget(ctx.ctx.log, ctx.ctx.projects, { ...preview, instances: [] });

  expect(stale).toStrictEqual({ error: 'stale' });

  const outcome = await forgetWidget(ctx.ctx.log, ctx.ctx.projects, preview);

  expect(outcome).toMatchObject({ status: 'forgotten' });

  const list = await ctx.call('widget.list', {});

  expect(list['widgets']).toStrictEqual([]);
});

test('it erases managed widget call and result copies while keeping a separate source record', async () => {
  const ctx = await setupTest();

  const runtime = ctx.ctx;
  const log = runtime.log;
  const effects = buildTestErasureEffects();

  const erasure = makeErasureRunner({
    log,
    definitions: runtime.definitions,
    effects: effects.effects,
  });

  const projects = await startProjects({
    log,
    definitions: runtime.definitions,
    erasure,
    blobs: createSQLiteBlobStore(log.writer),
    limits: { projectBytes: 500_000, totalBytes: 600_000 },
  });

  const definitions = runtime.definitions();

  const [call, source] = await writeRecords(log, [
    {
      kind: 'tool_called',
      definitions,
      thread: 'conversation',
      payload: { tool: 'widget.set_inputs' },
      erasable: { input: { location: 'field' } },
    },
    { kind: 'tool_result', definitions, thread: 'conversation', erasable: { body: 'external' } },
  ]);

  invariant(call && source);

  const tools = buildWidgetTools({ ...runtime, readProjects: () => projects });
  const tool = tools.find((candidate) => candidate.name === 'widget.set_inputs');

  invariant(tool);

  const updated = await tool.run(
    {
      callID: 'change-location',
      tool: tool.name,
      input: { instance: ctx.instance, inputs: { location: 'field' } },
      toolUseID: null,
    },
    {
      callSequence: call.sequence,
      run: {
        runID: 'run',
        thread: 'conversation',
        model: { profile: 'tests', model: 'local' },
        tools: [tool.name],
      },
    },
  );

  invariant(updated.status === 'ok' && updated.writeBeside);

  const beside = updated.writeBeside;

  const [result] = await writeRecords(log, [
    {
      kind: 'tool_result',
      definitions,
      thread: 'conversation',
      erasable: { result: updated.result },
    },
  ]);

  invariant(result);

  await withWriteTransaction(log.writer, (tx) => beside(tx, result.sequence));

  const records = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'key_id'])
    .where('sequence', 'in', [call.sequence, result.sequence])
    .execute();

  const targets = records.map((record) => ({
    id: String(record.sequence),
    keyIDs: record.key_id === null ? [] : [record.key_id],
    childIDs: [],
  }));

  erasure.register(buildTestErasable({ kind: 'record', childKind: 'image', targets, events: [] }));

  await ctx.call('widget.retire', { instance: ctx.instance });
  await ctx.call('widget.retire', { widget: ctx.widget });

  const preview = await readWidgetForget(log, ctx.widget);

  invariant(preview);

  await forgetWidget(log, projects, preview);

  const left = await readRecords(log, {
    afterSequence: 0,
    sequences: [call.sequence, source.sequence, result.sequence],
  });

  expect(left.map((item) => item.record.erasable.status)).toStrictEqual([
    'shredded',
    'readable',
    'shredded',
  ]);

  const [late] = await Promise.allSettled([
    withWriteTransaction(log.writer, (tx) => beside(tx, result.sequence)),
  ]);

  expect(late).toMatchObject({ status: 'rejected' });
});
