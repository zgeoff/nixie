import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Encoder } from '@heynixie/search';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { buildScriptedEncoder } from './build-scripted-encoder.ts';
import { startSearchHost } from './start-search-host.ts';

// Each test kills a nixie process at a point in search's work, then starts a new host on the same
// data file and checks what search kept.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-search-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-search-child.ts');

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const lineSchema = z.object({
    mode: z.string(),
    note: z.object({ type: z.string(), id: z.string() }),
  });

  return {
    killAfter: async (mode: 'encoded' | 'held' | 'forgotten') => {
      const child = Bun.spawn(['bun', childPath, mode, dataPath], {
        stdout: 'pipe',
        stderr: 'inherit',
      });

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      const reader = child.stdout.getReader();

      const chunk = await reader.read();

      const text = new TextDecoder().decode(chunk.value);

      const line: unknown = JSON.parse(text);

      child.kill('SIGKILL');

      await child.exited;

      return lineSchema.parse(line).note;
    },
    startWith: async (encoder: Encoder) => {
      const started = await startSearchHost({ dataPath, encoder });

      onTestFinished(async () => {
        await started.stop();
      });

      return started;
    },
    startAgain: async () => {
      const scripted = buildScriptedEncoder();

      const started = await startSearchHost({ dataPath, encoder: scripted.encoder });

      onTestFinished(async () => {
        await started.stop();
      });

      return { ...started, encodedDocuments: scripted.encodedDocuments };
    },
  };
}

test('it finds a note by meaning after a kill, from its stored vectors, with no encode', async () => {
  const ctx = setupTest();

  const note = await ctx.killAfter('encoded');
  const restarted = await ctx.startAgain();

  const found = await waitFor(async () => {
    const result = await restarted.readNoteHits('heating');

    expect(result.mode).toBe('hybrid');

    return result;
  });

  expect({ found, encoded: restarted.encodedDocuments }).toStrictEqual({
    found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
    encoded: [],
  });
});

test('it encodes a note again after a kill while its text was encoding', async () => {
  const ctx = setupTest();

  const note = await ctx.killAfter('held');
  const restarted = await ctx.startAgain();

  const found = await waitFor(async () => {
    const result = await restarted.readNoteHits('heating');

    expect(result.hits).toHaveLength(1);

    return result;
  });

  expect({ found, encoded: restarted.encodedDocuments }).toStrictEqual({
    found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
    encoded: ['The boiler service is booked for the 14th'],
  });
});

test('it finds a forgotten note by neither its words nor its meaning after a kill', async () => {
  const ctx = setupTest();

  await ctx.killAfter('forgotten');

  const restarted = await ctx.startAgain();

  const byMeaning = await waitFor(async () => {
    const result = await restarted.readNoteHits('heating');

    expect(result.mode).toBe('hybrid');

    return result;
  });

  const byWords = await restarted.readNoteHits('boiler');

  expect({ byMeaning, byWords, encoded: restarted.encodedDocuments }).toStrictEqual({
    byMeaning: { hits: [], mode: 'hybrid' },
    byWords: { hits: [], mode: 'hybrid' },
    encoded: [],
  });
});

test('it stops within the stop budget while an encode is stalled, reports search pending, and releases the model once the encode ends', async () => {
  const ctx = setupTest();
  const held = buildScriptedEncoder({ documents: 'held' });

  const first = await ctx.startWith(held.encoder);
  const note = await first.write('The boiler service is booked for the 14th');

  await held.waitForHeldDocument();

  const report = await first.stop();

  held.releaseDocuments();

  const encodedAtRelease = await waitFor(() => {
    const encoded = held.readEncodedAtRelease();

    expect(encoded).not.toBeNull();

    return encoded;
  });

  const restarted = await ctx.startAgain();

  const found = await waitFor(async () => {
    const result = await restarted.readNoteHits('heating');

    expect(result.hits).toHaveLength(1);

    return result;
  });

  expect({ report, encodedAtRelease, found, encoded: restarted.encodedDocuments }).toStrictEqual({
    report: {
      abandoned: [
        'search: the encoder is still finishing a text, and releases its model once that text ends',
      ],
      errors: [],
    },
    encodedAtRelease: ['The boiler service is booked for the 14th'],
    found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
    encoded: ['The boiler service is booked for the 14th'],
  });
});
