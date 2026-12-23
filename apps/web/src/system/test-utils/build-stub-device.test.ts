import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildStubDevice } from './build-stub-device.ts';

test('it shares what one tab writes with another, and tells only the other', async () => {
  const device = buildStubDevice();
  const first = device.buildTab();
  const second = device.buildTab();
  const told: string[] = [];

  first.subscribe(() => {
    told.push('first');
  });

  second.subscribe(() => {
    told.push('second');
  });

  first.write('garden.bed', 'ferns');

  await waitFor(() => {
    expect({
      told,
      read: second.read('garden.bed'),
      keys: second.listKeys('garden.'),
    }).toStrictEqual({
      told: ['second'],
      read: 'ferns',
      keys: ['garden.bed'],
    });
  });
});

test('it tells a tab nothing once it stopped listening, and shares a removal', async () => {
  const device = buildStubDevice();
  const first = device.buildTab();
  const second = device.buildTab();
  const told: string[] = [];

  const stop = second.subscribe(() => {
    told.push('second');
  });

  stop();

  first.write('garden.bed', 'ferns');
  first.remove('garden.bed');

  await Promise.resolve();

  expect({ told, read: second.read('garden.bed') }).toStrictEqual({ told: [], read: null });
});

test('it runs the work of two tabs under one name one after another', async () => {
  const device = buildStubDevice();
  const gate = Promise.withResolvers<void>();
  const ran: string[] = [];

  const first = device.buildTab().runExclusive('water', async () => {
    await gate.promise;

    ran.push('first');
  });

  const second = device.buildTab().runExclusive('water', () => {
    ran.push('second');

    return Promise.resolve();
  });

  gate.resolve();

  await Promise.all([first, second]);

  expect(ran).toStrictEqual(['first', 'second']);
});

test('it keeps files for every tab until one removes or clears them', async () => {
  const device = buildStubDevice();
  const first = device.buildTab().files;
  const second = device.buildTab().files;

  const leaf = new File(['a leaf'], 'leaf.png');

  await first.write('press-1', [leaf]);
  await first.write('press-2', [leaf]);

  const kept = await second.read('press-1');

  await second.remove('press-1');

  const removed = await first.read('press-1');

  await second.clear();

  expect({ kept, removed, left: device.files.size }).toStrictEqual({
    kept: [leaf],
    removed: [],
    left: 0,
  });
});

test('it refuses to write once the browser has no room', async () => {
  const device = buildStubDevice();
  const tab = device.buildTab();

  device.refuses.texts = true;
  device.refuses.files = true;

  const isWritten = tab.write('garden.bed', 'ferns');

  await expect(tab.files.write('press-1', [])).rejects.toThrow('the browser has no room');

  expect(isWritten).toBe(false);
});
