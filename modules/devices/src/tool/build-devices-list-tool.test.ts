import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { startTestDevices } from '../test-utils';
import { seedWidget } from '../test-utils/seed-widget';

async function setupTest() {
  const ctx = await startTestDevices();

  return {
    ...ctx,
    send: (identityID: string, thread = conversationTaskID) =>
      writeRecords(ctx.log, [
        {
          kind: ownerMessageCodec.kind,
          thread,
          definitions: ctx.definitions(),
          payload: ownerMessageCodec.encode({ identityID, spans: 'as_sent' }),
          erasable: { text: 'Show the trail map.' },
        },
      ]),
  };
}

test('it lists an enrolled device with its screen off and nothing it shows', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.device({ name: 'desk panel' });
  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: {
      devices: [
        {
          shortID: device.deviceID,
          name: 'desk panel',
          deviceKind: 'screen',
          onCall: false,
          screen: 'off',
          camera: 'off',
          online: false,
          wake: [],
          pixels: null,
          showing: null,
          layout: null,
        },
      ],
    },
  });
});

test('it gives an online device its size and what it shows', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 2 });

  await ctx.call('device.show', {
    device: device.deviceID,
    content: { kind: 'markdown', text: '# Saturday' },
    minutes: 10,
  });

  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: {
      devices: [
        {
          shortID: device.deviceID,
          name: 'desk panel',
          deviceKind: 'screen',
          onCall: false,
          screen: 'on',
          camera: 'off',
          online: true,
          wake: [],
          pixels: { width: 1920, height: 480, pixelRatio: 2 },
          showing: { kind: 'markdown', until: '2026-11-21T08:10:00.000Z' },
          layout: null,
        },
      ],
    },
  });
});

test('it names the image an online device shows', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  await ctx.seed.image('k3x9m2p7qa');

  ctx.streams.open(device.deviceID, { width: 800, height: 600, pixelRatio: 1 });

  await ctx.call('device.show', {
    device: device.deviceID,
    content: { kind: 'image', image: 'k3x9m2p7qa', fit: 'fill' },
  });

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({
    result: { devices: [{ showing: { kind: 'image', image: 'k3x9m2p7qa', until: null } }] },
  });
});

test('it lists the screen as idle when no region shows content and no show covers the layout', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({ result: { devices: [{ showing: { kind: 'idle' } }] } });
});

test('it lists the screen as the layout when a region has a background and no show covers it', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.call('device.layout', {
    device: device.deviceID,
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [{ name: 'garden', column: 1, row: 1, background: 'teal' }],
  });

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({ result: { devices: [{ showing: { kind: 'layout' } }] } });
});

test('it lists the screen as the layout when a region shows content and no show covers it', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const instance1 = await seedWidget(ctx, { html: 'Bins go out tonight' });

  await ctx.call('device.region', {
    device: device.deviceID,
    region: 'note',
    instance: instance1,
  });

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({ result: { devices: [{ showing: { kind: 'layout' } }] } });
});

test('it gives an offline device the time its last connection closed', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  const stream = ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });
  const closedAtMs = ctx.clock.now();

  await ctx.closeStream(device.deviceID, stream);

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({
    result: { devices: [{ online: false, offlineSinceMs: closedAtMs }] },
  });
});

test('it keeps a device online in the list for 60 s after its last connection closed', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.screenOnDevice({ name: 'desk panel' });

  const stream = ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  stream.close();
  ctx.clock.advance(59_000);

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({ result: { devices: [{ online: true }] } });
});

test('it lists a client device and a screen device by their kind', async () => {
  const ctx = await setupTest();
  const client = await ctx.seed.device({ name: 'kitchen laptop', deviceKind: 'client' });
  const screen = await ctx.seed.device({ name: 'hall panel', deviceKind: 'screen' });
  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: {
      devices: expect.toIncludeSameMembers([
        expect.objectContaining({ shortID: client.deviceID, deviceKind: 'client' }),
        expect.objectContaining({ shortID: screen.deviceID, deviceKind: 'screen' }),
      ]),
    },
  });
});

test('it marks the last client to send a conversation message independently of a live call', async () => {
  const ctx = await setupTest();
  const phone = await ctx.seed.device({ name: 'trail phone', deviceKind: 'client' });
  const tablet = await ctx.seed.device({ name: 'desk tablet', deviceKind: 'client' });

  ctx.setCallSession(tablet.identityID);

  await ctx.send(tablet.identityID);
  await ctx.send(phone.identityID);
  await ctx.send(tablet.identityID, 'another-task');

  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: {
      devices: expect.toIncludeSameMembers([
        expect.objectContaining({ shortID: phone.deviceID, sentLastMessage: true, onCall: false }),
        expect.objectContaining({ shortID: tablet.deviceID, sentLastMessage: false, onCall: true }),
      ]),
    },
  });
});

test('it does not fall back to an earlier sender after the latest message is forgotten', async () => {
  const ctx = await setupTest();
  const client = await ctx.seed.device({ deviceKind: 'client' });

  await ctx.send(client.identityID);

  const [message] = await ctx.send(client.identityID);

  invariant(message);

  await ctx.removeKey(message.sequence);

  const listed = await ctx.call('device.list', {});

  expect(listed).toMatchObject({ result: { devices: [{ shortID: client.deviceID }] } });
  expect(listed).not.toHaveProperty('result.devices.0.sentLastMessage');
});

test('it omits the conversation sender in the device list of a background task', async () => {
  const ctx = await setupTest();
  const client = await ctx.seed.device({ deviceKind: 'client' });

  await ctx.send(client.identityID);

  const listed = await ctx.call('device.list', {}, 'trail-task');

  expect(listed).toMatchObject({ result: { devices: [{ shortID: client.deviceID }] } });
  expect(listed).not.toHaveProperty('result.devices.0.sentLastMessage');
});

test('it marks only the device of the call-carrying session onCall', async () => {
  const ctx = await setupTest();
  const carrier = await ctx.seed.device({ name: 'kitchen laptop', deviceKind: 'client' });
  const other = await ctx.seed.device({ name: 'hall panel', deviceKind: 'screen' });

  ctx.setCallSession(carrier.identityID);

  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: {
      devices: expect.toIncludeSameMembers([
        expect.objectContaining({ shortID: carrier.deviceID, onCall: true }),
        expect.objectContaining({ shortID: other.deviceID, onCall: false }),
      ]),
    },
  });
});

test('it marks no device onCall while no call is live', async () => {
  const ctx = await setupTest();
  const device = await ctx.seed.device({ name: 'kitchen laptop', deviceKind: 'client' });
  const listed = await ctx.call('device.list', {});

  expect(listed).toStrictEqual({
    status: 'ok',
    result: { devices: [expect.objectContaining({ shortID: device.deviceID, onCall: false })] },
  });
});
