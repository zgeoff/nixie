import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Encoder } from '@heynixie/search';
import { waitFor } from '@zgeoff/testing';
import { buildScriptedEncoder } from './build-scripted-encoder.ts';
import { startSearchHost } from './start-search-host.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-search-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    start: async (encoder: Encoder) => {
      const started = await startSearchHost({
        dataPath: join(folder, 'nixie.db'),
        encoder,
        stopTimeoutMs: 300,
      });

      onTestFinished(async () => {
        await started.stop();
      });

      return started;
    },
  };
}

test('it stops within the stop budget while an encode is stalled, reports search pending, and releases the model once the encode ends', async () => {
  const ctx = setupTest();
  const held = buildScriptedEncoder({ documents: 'held' });

  const first = await ctx.start(held.encoder);
  const note = await first.write('The boiler service is booked for the 14th');

  await held.waitForHeldDocument();

  const report = await first.stop();

  held.releaseDocuments();

  const encodedAtRelease = await waitFor(() => {
    const encoded = held.readEncodedAtRelease();

    expect(encoded).not.toBeNull();

    return encoded;
  });

  const scripted = buildScriptedEncoder();

  const restarted = await ctx.start(scripted.encoder);

  const found = await waitFor(async () => {
    const result = await restarted.readNoteHits('heating');

    expect(result.hits).toHaveLength(1);

    return result;
  });

  expect({ report, encodedAtRelease, found, encoded: scripted.encodedDocuments }).toStrictEqual({
    report: {
      abandoned: [],
      errors: [
        'search: the encoder is still finishing a text, and releases its model once that text ends',
      ],
    },
    encodedAtRelease: ['The boiler service is booked for the 14th'],
    found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
    encoded: ['The boiler service is booked for the 14th'],
  });
});

test('it reports nothing pending and releases the model when no encode is in flight', async () => {
  const ctx = setupTest();
  const scripted = buildScriptedEncoder();

  const started = await ctx.start(scripted.encoder);

  await waitFor(async () => {
    const found = await started.readNoteHits('boiler');

    expect(found).toMatchObject({ mode: 'hybrid' });
  });

  const report = await started.stop();

  expect({ report, sessions: scripted.sessionEvents }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    sessions: ['open', 'close'],
  });
});

test('it reports an encoder that fails to close within the budget by the error name', async () => {
  const ctx = setupTest();
  const scripted = buildScriptedEncoder({ close: 'throw' });

  const started = await ctx.start(scripted.encoder);

  await waitFor(async () => {
    const found = await started.readNoteHits('boiler');

    expect(found).toMatchObject({ mode: 'hybrid' });
  });

  const report = await started.stop();

  expect({ report, logged: started.logged }).toStrictEqual({
    report: { abandoned: [], errors: ['search: the encoder failed to close: RangeError'] },
    logged: [
      { event: 'search.close_failed', feature: 'search', error: 'RangeError' },
      { event: 'kernel.stop_failed', step: 'service', service: 'search', failures: 1 },
    ],
  });
});
