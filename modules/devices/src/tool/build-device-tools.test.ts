import { expect, test } from 'bun:test';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { startTestDevices } from '../test-utils';
import { buildDeviceTools } from './build-device-tools';

async function setupTest() {
  const ctx = await startTestDevices();

  const registry = buildToolRegistry(
    buildDeviceTools({
      log: ctx.log,
      definitions: ctx.definitions,
      clock: ctx.clock,
      streams: ctx.streams,
      readCallSession: ctx.readCallSession,
    }),
    testToolTextValues,
  );

  return {
    ...ctx,
    describe: (tool: string) => registry.findTool(tool)?.definition.description,
    isValid: (tool: string, input: unknown) =>
      registry.findTool(tool)?.parseInput(input).isValid ?? null,
  };
}

test.each(['device.show', 'device.layout', 'device.region'])(
  'it explains that %s does not notify the owner or confirm they saw the screen',
  async (tool) => {
    const ctx = await setupTest();

    expect(ctx.describe(tool)).toInclude(
      "This doesn't notify your human, and they may not be looking at the screen.",
    );
  },
);

test('it registers the device tools', async () => {
  const ctx = await setupTest();

  expect(ctx.isValid('device.layout', { device: 'dk4m7q2w9x', clear: true })).toBeTrue();
  expect(ctx.isValid('device.read', { device: 'dk4m7q2w9x', region: 'pond' })).toBeTrue();

  expect(
    ctx.isValid('device.read', { device: 'dk4m7q2w9x', region: 'pond', shown: 'old' }),
  ).toBeFalse();

  expect(ctx.isValid('device.preview', { device: 'dk4m7q2w9x', save: true })).toBeTrue();
});

test('it lets a layout with an overlap and a bad name reach the tool, which refuses it', async () => {
  const ctx = await setupTest();

  expect(
    ctx.isValid('device.layout', {
      device: 'dk4m7q2w9x',
      columns: ['0fr'],
      rows: ['1fr'],
      regions: [
        { name: 'Pond!', column: 1, row: 1 },
        { name: 'note', column: 1, row: 1 },
      ],
    }),
  ).toBeTrue();
});

test.each(['board', null])(
  'it accepts a widget instance or a clear request (%s)',
  async (instance) => {
    const ctx = await setupTest();

    expect(
      ctx.isValid('device.region', { device: 'dk4m7q2w9x', region: 'pond', instance }),
    ).toBeTrue();

    expect(ctx.describe('device.send_to_page')).toBeUndefined();
  },
);

test.each([
  { title: 'a page', content: { kind: 'html', html: '<p>Field</p>' } },
  { title: 'a clock', content: { kind: 'live', live: 'clock', format: 'HH:mm:ss' } },
  {
    title: 'a countdown',
    content: { kind: 'live', live: 'countdown', to: '2026-12-24T18:00:00Z', label: 'Eve' },
  },
  { title: 'an image', content: { kind: 'image', image: 'k3x9m2p7qa', fit: 'fill' } },
])('it refuses $title as the content of a region', async (row) => {
  const ctx = await setupTest();

  expect(
    ctx.isValid('device.region', {
      device: 'dk4m7q2w9x',
      region: 'pond',
      content: row.content,
      minutes: 30,
      // oxlint-disable-next-line unicorn/no-thenable -- the tool's input is named then
      then: 'previous',
    }),
  ).toBeFalse();
});

test('it refuses minutes below 1 for a region', async () => {
  const ctx = await setupTest();

  expect(
    ctx.isValid('device.region', {
      device: 'dk4m7q2w9x',
      region: 'pond',
      instance: 'board',
      minutes: 0,
    }),
  ).toBeFalse();
});
