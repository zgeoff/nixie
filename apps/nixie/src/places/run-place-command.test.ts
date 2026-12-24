import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runNixieCommand } from '../run-nixie-command.ts';
import { openImpdRuntime } from '../start/open-impd-runtime.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-places-command-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const run = async (argv: readonly string[], stopped = Promise.resolve()) => {
    const lines: string[] = [];

    const code = await runNixieCommand({
      argv,
      fetch,
      env: {
        NIXIE_DATA_PATH: installed.dataPath,
        NIXIE_ROOT_KEY_PATH: installed.rootKeyPath,
        NIXIE_FILES_DIR: join(folder, 'files'),
      },
      print: (line) => {
        lines.push(line);
      },
      stopRequested: stopped,
      readText: (path) => readFile(path, 'utf8'),
      openRuntime: openImpdRuntime,
      readGuestScript: () => Promise.resolve(new Uint8Array(8)),
    });

    return { code, lines };
  };

  const marked = z.object({ answer: z.object({ placeID: z.string() }) });

  return {
    readPlaceID: (ran: unknown) => marked.parse(ran).answer.placeID,

    // Runs nixie until the test ends, once its host socket answers.
    start: async () => {
      const stop = Promise.withResolvers<void>();
      const running = run(['start'], stop.promise);

      stack.defer(async () => {
        stop.resolve();

        await running;
      });

      await waitFor(async () => {
        const health = await run(['health']);

        invariant(health.code === 0, `nixie does not run yet: ${health.lines.join(' ')}`);
      });
    },
    run,
    places: async (...args: readonly string[]) => {
      const ran = await run(['places', ...args]);

      const [line] = ran.lines;

      invariant(line !== undefined, 'the command printed a line');

      const answer: unknown = JSON.parse(line);

      return { code: ran.code, answer };
    },
  };
}

test('it marks a place known, lists it, and takes it off again, with nobody there to ask', async () => {
  const ctx = await setupTest();

  await ctx.start();

  const first = await ctx.places('mark-known', 'Sam@Shop.example', '--name', 'Sam');
  const again = await ctx.places('mark-known', 'sam@shop.example.');
  const listed = await ctx.places('list');

  const placeID = ctx.readPlaceID(first);

  const unmarked = await ctx.places('unmark', placeID);
  const emptied = await ctx.places('list');

  expect({ first, again, listed, unmarked, emptied }).toMatchObject({
    first: { code: 0, answer: { kind: 'marked', isNew: true } },
    again: { code: 0, answer: { kind: 'marked', placeID, isNew: false } },
    listed: {
      code: 0,
      answer: {
        kind: 'listed',
        places: [
          { placeID, place: 'sam@shop.example', kind: 'address', level: 'known', name: 'Sam' },
        ],
      },
    },
    unmarked: { code: 0, answer: { kind: 'unmarked' } },
    emptied: { code: 0, answer: { kind: 'listed', places: [] } },
  });
});

test('it says why it refuses a place that it cannot read, and an ID that no known place has', async () => {
  const ctx = await setupTest();

  await ctx.start();

  const marking = await ctx.places('mark-known', 'Sam <sam@shop.example>');
  const unmarking = await ctx.places('unmark', 'plc-404');

  expect([marking, unmarking]).toStrictEqual([
    {
      code: 1,
      answer: { kind: 'refused', reason: 'unreadable', detail: expect.stringContaining('alone') },
    },
    {
      code: 1,
      answer: {
        kind: 'refused',
        reason: 'missing',
        detail: 'No place on the list has that ID.',
      },
    },
  ]);
});

test('it says that no nixie runs', async () => {
  const ctx = await setupTest();
  const listed = await ctx.places('list');

  expect(listed).toStrictEqual({
    code: 1,
    answer: {
      kind: 'refused',
      reason: 'not-running',
      detail: expect.stringContaining('run nixie start first'),
    },
  });
});

test('it prints how to use the command after a mistake', async () => {
  const ctx = await setupTest();
  const mistaken = await ctx.run(['places', 'block', 'shop.example']);

  expect(mistaken).toStrictEqual({
    code: 2,
    lines: [expect.stringMatching(/^usage: /u)],
  });
});
