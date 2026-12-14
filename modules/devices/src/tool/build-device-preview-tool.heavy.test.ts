import { expect, mock, test } from 'bun:test';
import { runRecordForget } from '@heynixie/api';
import { readImageEntry, readPhotoImageIDs } from '@heynixie/connectors/image';
import {
  encodeTestImage,
  readImageID,
  readToolResult,
  seedImage,
  seedOwnerPhoto,
} from '@heynixie/connectors/test-utils';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { createConversationTask } from '@heynixie/tasks/task';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildStubActionQueue, testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { followDevice } from '../stream/follow-device';
import { seedScreenOnDevice, startTestDevicesAPI } from '../test-utils';
import { buildInlineTools } from '../test-utils/build-inline-tools';
import { seedLayout } from '../test-utils/seed-layout';
import type { DevicePreviewOptions } from './device-tool-options';
import { writeShow } from './write-show';

async function setupTest() {
  const api = await startTestDevicesAPI(undefined, { hasLogIndex: true });

  const log = api.context.log;
  const thread = 'conversation';

  await createConversationTask(api.context);

  const screen = await seedScreenOnDevice(api.context);

  const device = screen.deviceID;
  const pixels = { width: 64, height: 48, pixelRatio: 1 };

  api.streams.open(device, pixels);

  const encoded = await encodeTestImage(pixels, 'png');

  const png = new Uint8Array(encoded);

  const draw = mock<DevicePreviewOptions['draw']>(() =>
    Promise.resolve({ kind: 'picture' as const, png, refused: [] }),
  );

  const options = {
    ...api.context,
    streams: api.streams,
    readCallSession: () => Promise.resolve(null),
    preview: { assets: [], draw, timeZone: 'UTC', canSaveImages: true },
  };

  await seedLayout(options, device);

  const tools = buildInlineTools(options);
  const registry = buildToolRegistry(tools, testToolTextValues);

  const run = {
    runID: 'run-1',
    thread,
    tools: tools.map((tool) => tool.name),
    model: { model: 'model-a', profile: 'chat-direct' },
  };

  const call = (tool: string, input: JSONObject) =>
    runToolCall({ tool, input: { device, ...input }, toolUseID: null }, run, {
      registry,
      log,
      definitions: options.definitions,
      decide: buildAllowingDecisionPoint(),
      queue: buildStubActionQueue().queue,
      queuedWaitMs: 10_000,
    });

  return {
    log,
    device,
    options,
    draw,
    png,
    call,
    beginImageForget: async (image: string) => {
      const forgets = api.context.readForgets?.();

      invariant(forgets);

      await forgets.image.begin({ image }, { by: 'user' });
    },
    writePreview: async () => {
      const result = await call('device.preview', { save: true });

      return readImageID(readToolResult(result));
    },
    forget: (sequence: number) => runRecordForget(api.context, { thread, sequence }),
  };
}

test('it forgets a preview of a show that started its timer on reconnect', async () => {
  const ctx = await setupTest();

  const show = {
    deviceID: ctx.device,
    thread: 'conversation',
    content: { kind: 'markdown' as const, text: 'Torch' },
  };

  await writeShow(ctx.options, { ...show, lastsMs: 60_000, untilMs: null });

  const [waiting] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['device.shown'] });

  invariant(waiting);

  await writeShow(ctx.options, {
    ...show,
    ifShownSequence: waiting.record.sequence,
    untilMs: ctx.options.clock.now() + 60_000,
  });

  const saved = await ctx.writePreview();

  await ctx.forget(waiting.record.sequence);

  const entry = await readImageEntry(ctx.log, saved);

  expect(entry.kind).toBe('forgotten');
});

test('it leaves a forgotten retained message out of later previews', async () => {
  const ctx = await setupTest();

  await ctx.call('device.region', {
    region: 'note',
    content: { kind: 'html', html: '<p>Outlook</p>' },
  });

  const events = followDevice({
    ...ctx.options,
    deviceID: ctx.device,
    pixels: { width: 64, height: 48, pixelRatio: 1 },
  });

  await events.next();
  await events.next();
  await ctx.call('device.send_to_page', { region: 'note', data: 'Windy', retain: true });

  const [message] = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['tool_called'],
    order: 'newest',
    limit: 1,
  });

  invariant(message);

  const original = await ctx.writePreview();

  await ctx.forget(message.record.sequence);
  await ctx.call('device.send_to_page', { region: 'note', data: 'Clear' });

  const next = await events.next();

  await events.return();

  const erased = await readImageEntry(ctx.log, original);
  const saved = await ctx.writePreview();
  const fresh = await readImageEntry(ctx.log, saved);

  const files = ctx.draw.mock.calls.at(-1)?.[0].files ?? [];
  const pages = files.map((file) => Buffer.from(file.base64, 'base64').toString('utf8')).join('');

  expect(pages).not.toContain('Windy');
  expect(next.value).toMatchObject({ kind: 'message', data: 'Clear' });
  expect([erased.kind, fresh.kind]).toStrictEqual(['forgotten', 'ok']);
});

test('it refuses a save once an image forget starts during rendering', async () => {
  const ctx = await setupTest();

  const image = 'k3x9m2p7qa';

  await seedImage(ctx.log, { image, source: 'file', bytes: ctx.png });

  await ctx.call('device.region', { region: 'pond', content: { kind: 'image', image } });

  ctx.draw.mockImplementation(async () => {
    await ctx.beginImageForget(image);

    return { kind: 'picture', png: ctx.png, refused: [] };
  });

  const result = await ctx.call('device.preview', { save: true });

  expect(result.isError).toBeTrue();

  expect(result.content).toMatchObject([
    { type: 'text', text: expect.stringContaining('image was forgotten') },
  ]);
});

test('it forgets the read, saved preview and later copies with their region', async () => {
  const ctx = await setupTest();

  const content = { kind: 'markdown', markdown: 'Cloudy' };

  await ctx.call('device.region', { region: 'note', content });

  const reply = await ctx.call('device.read', { region: 'note' });
  const [shown] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['device.region_shown'] });

  const [read] = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['tool_result'],
    order: 'newest',
    limit: 1,
  });

  invariant(shown && read);

  const first = await ctx.writePreview();
  const original = await readImageEntry(ctx.log, first);

  await ctx.call('device.region', { region: 'note', content: { kind: 'image', image: first } });

  const second = await ctx.writePreview();

  await ctx.forget(shown.record.sequence);

  const [after] = await readRecords(ctx.log, {
    afterSequence: 0,
    sequences: [read.record.sequence],
  });

  const saved = await readImageEntry(ctx.log, first);
  const copy = await readImageEntry(ctx.log, second);

  expect(readToolResult(reply)).toMatchObject({ content });
  expect(original).toMatchObject({ kind: 'ok', row: { size: '64x48', source: 'file' } });
  expect(after?.record.erasable.status).toBe('shredded');
  expect([saved.kind, copy.kind]).toStrictEqual(['forgotten', 'forgotten']);
});

test('it keeps photo approval and forgets a saved preview with the original photo message', async () => {
  const ctx = await setupTest();
  const sequence = await seedOwnerPhoto(ctx.log, { thread: 'conversation', width: 64, height: 48 });

  const image = 'k3x9m2p7qa';

  await seedImage(ctx.log, { image, source: 'photo', sourceSequence: sequence, bytes: ctx.png });

  await ctx.call('device.region', { region: 'pond', content: { kind: 'image', image } });

  await ctx.call('device.region', {
    region: 'note',
    content: { kind: 'markdown', markdown: 'Clear' },
  });

  const saved = await ctx.writePreview();
  const photos = await readPhotoImageIDs(ctx.log, [saved]);

  await ctx.forget(sequence);

  const entry = await readImageEntry(ctx.log, saved);

  expect(photos).toStrictEqual([saved]);
  expect(entry.kind).toBe('forgotten');
});

test('it rolls back the picture if the owner forgets the source during rendering', async () => {
  const ctx = await setupTest();

  await ctx.call('device.region', {
    region: 'note',
    content: { kind: 'markdown', markdown: 'Fog' },
  });

  const [shown] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['device.region_shown'] });

  invariant(shown);

  ctx.draw.mockImplementation(async () => {
    await ctx.forget(shown.record.sequence);

    return { kind: 'picture', png: ctx.png, refused: [] };
  });

  const result = await ctx.call('device.preview', { save: true });

  expect(result.isError).toBeTrue();

  expect(result.content).toMatchObject([
    { type: 'text', text: expect.stringContaining('no longer available') },
  ]);
});
