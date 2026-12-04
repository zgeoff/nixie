import { expect, test } from 'bun:test';
import { createHeldTaps, tapLifetimeMs } from './create-held-taps';

async function setupTest() {
  const clock = { time: 1_000_000, now: () => clock.time };

  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);

  return { clock, key, taps: createHeldTaps(clock) };
}

test('it gives the key back to the action it was held for and to no other', async () => {
  const ctx = await setupTest();

  ctx.taps.hold('action-1', { entryID: 'entry-1', key: ctx.key, sequence: 1 });

  expect({
    own: ctx.taps.read('action-1')?.entryID,
    other: ctx.taps.read('action-2'),
  }).toStrictEqual({ own: 'entry-1', other: null });
});

test('it finds no key once the tap lifetime has passed', async () => {
  const ctx = await setupTest();

  ctx.taps.hold('action-1', { entryID: 'entry-1', key: ctx.key, sequence: 1 });

  ctx.clock.time += tapLifetimeMs;

  expect(ctx.taps.read('action-1')).toBeNull();
});

test('it drops every key of an entry and names the actions that held them', async () => {
  const ctx = await setupTest();

  ctx.taps.hold('action-1', { entryID: 'entry-1', key: ctx.key, sequence: 1 });
  ctx.taps.hold('action-2', { entryID: 'entry-1', key: ctx.key, sequence: 1 });
  ctx.taps.hold('action-3', { entryID: 'entry-2', key: ctx.key, sequence: 1 });

  const dropped = ctx.taps.dropEntry('entry-1');

  expect({
    dropped,
    left: [ctx.taps.read('action-1'), ctx.taps.read('action-2'), ctx.taps.read('action-3')].map(
      (tap) => tap?.entryID ?? null,
    ),
  }).toStrictEqual({ dropped: ['action-1', 'action-2'], left: [null, null, 'entry-2'] });
});

test('it lists a key as confirmed only after its answer committed', async () => {
  const ctx = await setupTest();

  ctx.taps.hold('action-1', { entryID: 'entry-1', key: ctx.key, sequence: 1 });

  const before = ctx.taps.listConfirmed();

  ctx.taps.confirm('action-1');

  expect({ before, after: ctx.taps.listConfirmed() }).toStrictEqual({
    before: [],
    after: ['action-1'],
  });
});
