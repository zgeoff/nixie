import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SendRefusedError } from '@heynixie/kernel';
import type { Outbox } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import { startSendHost } from './start-send-host.ts';

async function setupTest(outbox: Outbox) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-send-reasons-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const sending = await startSendHost({
    dataPath: join(folder, 'data.db'),
    serviceURL: 'http://club.test',
    atMs: 1_800_000_000_000,
    retry: { kind: 'never' },
    hasProbe: false,

    // The service refuses for good, and its refusal quotes the note it was sent.
    fetch: () => Promise.reject(new SendRefusedError('the club refused marker-note-7301')),
    outbox,
  });

  onTestFinished(async () => {
    await sending.host.stop();
  });

  return {
    post: sending.post,
    stop: () => sending.host.stop(),

    // The files that hold each text, live or after a stop.
    readHolders: (texts: readonly string[]) =>
      texts.map((held) =>
        readdirSync(folder).filter((name) =>
          readFileSync(join(folder, name)).toString('latin1').includes(held),
        ),
      ),
  };
}

test('it keeps the reason a send failed out of every data file, live and after a stop', async () => {
  const heard: string[] = [];

  const ctx = await setupTest((_tx, notice) => {
    heard.push(notice.result.kind);

    return Promise.resolve({ kind: 'delivered' });
  });

  await ctx.post('marker-note-7301');

  await waitFor(() => {
    expect(heard).toStrictEqual(['sent']);
  });

  const texts = ['marker-note-7301', 'the club refused', 'kernel.send-outcome'];
  const live = ctx.readHolders(texts);

  await ctx.stop();

  const some = expect.arrayContaining([expect.any(String)]);

  expect([live, ctx.readHolders(texts)]).toStrictEqual([
    [[], [], some],
    [[], [], some],
  ]);
});

test('it keeps the reason a notice waits out of every data file, live and after a stop', async () => {
  const heard: string[] = [];

  const ctx = await setupTest((_tx, notice) => {
    heard.push(notice.result.kind);

    return Promise.resolve({ kind: 'wait', reason: 'the thread marker-9120 is closed' });
  });

  await ctx.post('Seed swap on Sunday');

  await waitFor(() => {
    expect(heard).toStrictEqual(['sent']);
    expect(ctx.readHolders(['kernel.notice-waiting'])).not.toStrictEqual([[]]);
  });

  const live = ctx.readHolders(['marker-9120']);

  await ctx.stop();

  expect([live, ctx.readHolders(['marker-9120'])]).toStrictEqual([[[]], [[]]]);
});
