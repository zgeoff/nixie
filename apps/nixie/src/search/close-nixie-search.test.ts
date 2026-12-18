import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { buildNixieSearch } from './build-nixie-search.ts';
import { closeNixieSearch } from './close-nixie-search.ts';
import { buildNotebookOwner } from './test-utils/build-notebook-owner.ts';
import { buildScriptedEncoder } from './test-utils/build-scripted-encoder.ts';
import { buildSearchNotebook } from './test-utils/build-search-notebook.ts';

// A notebook that opts in to search, with an encoder whose document encodes wait until the test
// releases them. Its close waits for each encode in flight, as the ONNX session's does.
async function setupTest() {
  const scripted = buildScriptedEncoder({ documents: 'held' });

  const search = buildNixieSearch({
    owners: [buildNotebookOwner('notes')],
    encoder: scripted.encoder,
    report: () => {},
  });

  onTestFinished(() => {
    scripted.releaseDocuments();
  });

  const host = await startTestHost({
    features: [buildSearchNotebook('notes', search.for('notes'))],
  });

  return {
    scripted,
    search,
    write: (text: string) => host.capability().actUnchecked('notes.write', { text }),
    runEncodeWork: () => host.runWorker('notes.encode-search'),
  };
}

test('it reports search as pending when an encode outlasts the stop budget, and releases the model once the encode ends', async () => {
  const ctx = await setupTest();

  await ctx.write('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();

  const encoding = ctx.runEncodeWork();

  await ctx.scripted.waitForHeldDocument();

  const pending = await closeNixieSearch(ctx.search, { clock: systemClock, timeoutMs: 50 });

  ctx.scripted.releaseDocuments();

  await encoding;

  const encodedAtRelease = await waitFor(() => {
    const encoded = ctx.scripted.readEncodedAtRelease();

    expect(encoded).not.toBeNull();

    return encoded;
  });

  expect({ pending, encodedAtRelease }).toStrictEqual({
    pending: [
      'search: the encoder is still finishing a text, and releases its model once that text ends',
    ],
    encodedAtRelease: ['The boiler service is booked for the 14th'],
  });
});

test('it reports nothing pending and releases the model when no encode is in flight', async () => {
  const ctx = await setupTest();

  await ctx.runEncodeWork();

  const pending = await closeNixieSearch(ctx.search, { clock: systemClock, timeoutMs: 60_000 });

  expect({ pending, encodedAtRelease: ctx.scripted.readEncodedAtRelease() }).toStrictEqual({
    pending: [],
    encodedAtRelease: [],
  });
});

test('it reports a close that fails within the budget by the error name', async () => {
  const scripted = buildScriptedEncoder({ close: 'throw' });

  const search = buildNixieSearch({
    owners: [buildNotebookOwner('notes')],
    encoder: scripted.encoder,
    report: () => {},
  });

  const host = await startTestHost({
    features: [buildSearchNotebook('notes', search.for('notes'))],
  });

  await host.runWorker('notes.encode-search');

  await waitFor(async () => {
    const query = await search.for('notes').encodeQuery('boiler');

    expect(query).toMatchObject({ kind: 'vector' });
  });

  const pending = await closeNixieSearch(search, { clock: systemClock, timeoutMs: 60_000 });

  expect(pending).toStrictEqual(['search: the encoder failed to close: RangeError']);
});
