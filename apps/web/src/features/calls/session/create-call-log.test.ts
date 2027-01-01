import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { createCallLog } from './create-call-log.ts';

// happy-dom follows a clicked link as a page load, so the test stops the click and keeps what the
// link would have saved.
function setupTest() {
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const created = spyOn(document, 'createElement');
  const saved = spyOn(URL, 'createObjectURL');

  onTestFinished(() => {
    click.mockRestore();
    created.mockRestore();
    saved.mockRestore();
  });

  const clock = { nowMs: 1_900_000_000_000 };

  return {
    clock,
    log: createCallLog(() => clock.nowMs),
    readLink: (): unknown => created.mock.results.at(-1)?.value,
    readSaved: async (): Promise<unknown> => {
      const blob: unknown = saved.mock.calls.at(-1)?.[0];
      const text = blob instanceof Blob ? await blob.text() : 'null';

      return JSON.parse(text);
    },
  };
}

test('it names a saved log by the time', () => {
  const ctx = setupTest();

  ctx.log.write();

  expect(ctx.readLink()).toHaveProperty('download', 'nixie-call-1900000000000.json');
});

test('it times each event from the start of the call, and marks the moment you ask for', async () => {
  const ctx = setupTest();

  ctx.clock.nowMs += 2500;

  ctx.log.record('overlap');
  ctx.log.mark();
  ctx.log.write();

  expect(ctx.log.readMarkCount()).toBe(1);

  await expect(ctx.readSaved()).resolves.toStrictEqual([
    { elapsedMs: 2500, event: 'overlap' },
    { elapsedMs: 2500, event: 'marker' },
  ]);
});

test('it times an event as 0 ms when the clock steps back', async () => {
  const ctx = setupTest();

  ctx.clock.nowMs -= 6000;

  ctx.log.record('overlap');
  ctx.log.write();

  await expect(ctx.readSaved()).resolves.toStrictEqual([{ elapsedMs: 0, event: 'overlap' }]);
});

test('it keeps only volume levels of what it is given, and no words', async () => {
  const ctx = setupTest();

  ctx.log.record('levels', { mic: 12, detected: true, gain: 'the plums are ripe', heard: 'plums' });
  ctx.log.write();

  await expect(ctx.readSaved()).resolves.toStrictEqual([
    { elapsedMs: 0, event: 'levels', mic: 12, detected: true },
  ]);
});
