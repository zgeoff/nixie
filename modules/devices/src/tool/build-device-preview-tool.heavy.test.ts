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
import { seedScreenOnDevice, startTestDevicesAPI } from '../test-utils';
import { seedLayout } from '../test-utils/seed-layout';
import { buildDeviceTools } from './build-device-tools';
import type { DevicePreviewOptions } from './device-tool-options';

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
    preview: { draw, timeZone: 'UTC', canSaveImages: true },
  };

  await seedLayout(options, device);

  const tools = buildDeviceTools(options);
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
    draw,
    png,
    call,
    writePreview: async () => {
      const result = await call('device.preview', { save: true });

      return readImageID(readToolResult(result));
    },
    forget: (sequence: number) => runRecordForget(api.context, { thread, sequence }),
  };
}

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
