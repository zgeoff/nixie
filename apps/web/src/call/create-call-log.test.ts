import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createCallLog } from './create-call-log';

// happy-dom follows a clicked link as a page load, so the test stops the click and keeps what the
// link would have saved.
function setupTest() {
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const created = spyOn(document, 'createElement');
  const saved = spyOn(URL, 'createObjectURL');
  const revoked = spyOn(URL, 'revokeObjectURL');

  onTestFinished(() => {
    click.mockRestore();
    created.mockRestore();
    saved.mockRestore();
    revoked.mockRestore();
  });

  return {
    click,
    revoked,
    readLink: () => created.mock.results.at(-1)?.value,
    readSaved: () => {
      const blob: unknown = saved.mock.calls.at(-1)?.[0];

      return blob instanceof Blob ? blob.text() : Promise.resolve('');
    },
  };
}

test('it names a saved log by the time it is given', () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: 1_900_000_000_000 });
  const log = createCallLog(clock);

  log.write();

  expect(ctx.readLink()).toHaveProperty('download', 'nixie-call-1900000000000.json');
  expect(ctx.click).toHaveBeenCalledTimes(1);
});

test('it times each event from the clock it is given', async () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: 1_900_000_000_000 });
  const log = createCallLog(clock);

  clock.advance(2500);
  log.record('tone');
  log.write();

  const saved = await ctx.readSaved();

  expect(JSON.parse(saved)).toStrictEqual([{ elapsedMs: 2500, event: 'tone' }]);
});

test('it frees a saved log one second after the clock it is given saves it', () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: 1_900_000_000_000 });
  const log = createCallLog(clock);

  log.write();
  clock.advance(1000);

  expect(ctx.revoked).toHaveBeenCalledTimes(1);
});

test('it times an event as 0 ms when the clock it is given steps back', async () => {
  const ctx = setupTest();
  const fake = createFakeClock();
  const wall = { nowMs: 1_900_000_010_000 };
  const log = createCallLog({ now: () => wall.nowMs, schedule: fake.schedule });

  wall.nowMs = 1_900_000_004_000;

  log.record('tone');
  log.write();

  const saved = await ctx.readSaved();

  expect(JSON.parse(saved)).toStrictEqual([{ elapsedMs: 0, event: 'tone' }]);
});
