import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createCallLog } from './create-call-log';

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

  return {
    click,
    readLink: () => created.mock.results.at(-1)?.value,
    readSaved: () => {
      const blob: unknown = saved.mock.calls.at(-1)?.[0];

      return blob instanceof Blob ? blob.text() : Promise.resolve('');
    },
  };
}

test('it names a saved log by the time it is given', () => {
  const ctx = setupTest();
  const log = createCallLog(() => 1_900_000_000_000);

  log.write();

  expect(ctx.readLink()).toHaveProperty('download', 'nixie-call-1900000000000.json');
  expect(ctx.click).toHaveBeenCalledTimes(1);
});

test('it times each event from the clock it is given', async () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: 1_900_000_000_000 });
  const log = createCallLog(() => clock.now());

  clock.advance(2500);
  log.record('tone');
  log.write();

  const saved = await ctx.readSaved();

  expect(JSON.parse(saved)).toStrictEqual([{ elapsedMs: 2500, event: 'tone' }]);
});
