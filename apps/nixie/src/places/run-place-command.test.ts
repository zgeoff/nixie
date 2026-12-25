import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostAction } from '@heynixie/contract/host';
import { readSocketPath, requestAction } from '@heynixie/local-server';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runNixieCommand } from '../run-nixie-command.ts';
import { openImpdRuntime } from '../start/open-impd-runtime.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { runPlaceCommand } from './run-place-command.ts';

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
    act: (operation: string, input: HostAction['input']) =>
      requestAction(readSocketPath(installed.dataPath), fetch, { operation, input }, 60_000),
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
          {
            placeID,
            place: 'sam@shop.example',
            kind: 'address',
            level: 'known',
            name: 'Sam',
            addedBy: 'you',
          },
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

test.each([
  ['places.block', { place: 'shop.example' }],
  ['places.rename', { placeID: 'plc-1', name: 'Shop' }],
  ['places.lift-block', { placeID: 'plc-1', becomes: 'known' }],
  ['places.propose', { places: [{ place: 'shop.example', level: 'known', why: 'You read it.' }] }],
  ['places.propose-contact', { place: 'sam@shop.example' }],
  ['kernel.forget', { subject: { type: 'places.place', id: 'plc-1' } }],
])('it refuses %s on the host socket, because no command runs it', async (operation, input) => {
  const ctx = await setupTest();

  await ctx.start();

  const answer = await ctx.act(operation, input);

  expect(answer).toStrictEqual({ kind: 'failed', detail: 'this nixie has no such command' });
});

test('it lists every page as one list', async () => {
  const lines: string[] = [];

  const place = {
    placeID: 'plc-1',
    place: 'shop.example',
    kind: 'site',
    level: 'known',
    name: null,
    addedBy: 'you',
    addedAtMs: 0,
  };

  const code = await runPlaceCommand({
    socketPath: '/run/host.sock',
    command: { kind: 'list' },
    requestAction: (action) =>
      Promise.resolve({
        kind: 'answered',
        answer: {
          kind: 'done',
          value:
            action.input['after'] === 'plc-1'
              ? { places: [{ ...place, placeID: 'plc-2' }], nextAfter: null }
              : { places: [place], nextAfter: 'plc-1' },
        },
      }),
    print: (line) => {
      lines.push(line);
    },
  });

  expect({ code, printed: lines.map((line): unknown => JSON.parse(line)) }).toStrictEqual({
    code: 0,
    printed: [{ kind: 'listed', places: [place, { ...place, placeID: 'plc-2' }] }],
  });
});

test('it says to run the list again when a later page is refused', async () => {
  const lines: string[] = [];

  const code = await runPlaceCommand({
    socketPath: '/run/host.sock',
    command: { kind: 'list' },
    requestAction: (action) =>
      Promise.resolve({
        kind: 'answered',
        answer:
          action.input['after'] === undefined
            ? { kind: 'done', value: { places: [], nextAfter: 'plc-1' } }
            : {
                kind: 'refused',
                reason: 'missing',
                detail: 'No place on the list has that ID.',
              },
      }),
    print: (line) => {
      lines.push(line);
    },
  });

  expect({ code, lines }).toStrictEqual({
    code: 1,
    lines: [expect.stringContaining('run the command again: No place on the list has that ID.')],
  });
});

test.each([
  [
    'stopped part way',
    {
      kind: 'answered',
      answer: { kind: 'unfinished', detail: 'Part of it may have run.' },
    },
    'Part of it may have run.',
  ],
  [
    'stopped answering',
    { kind: 'cut-off', detail: 'the socket closed' },
    'nixie stopped answering, and may have made the change: the socket closed',
  ],
  [
    'has not answered yet',
    { kind: 'unfinished' },
    'nixie took the command, and has not answered it yet',
  ],
] as const)(
  'it says that a change may have been made, and exits with 1, when nixie %s',
  async (_title, answer, detail) => {
    const lines: string[] = [];

    const code = await runPlaceCommand({
      socketPath: '/run/host.sock',
      command: { kind: 'unmark', placeID: 'plc-1' },
      requestAction: () => Promise.resolve(answer),
      print: (line) => {
        lines.push(line);
      },
    });

    expect({ code, lines }).toStrictEqual({
      code: 1,
      lines: [JSON.stringify({ kind: 'unfinished', detail })],
    });
  },
);

test('it prints a name that would steer the terminal with its marks escaped, and the same value', async () => {
  const lines: string[] = [];

  const place = {
    placeID: 'plc-1',
    place: 'shop.example',
    kind: 'site',
    level: 'known',
    name: `shop${String.fromCodePoint(0x9b)}2J${String.fromCodePoint(0x20_2e)}`,
    addedBy: 'proposal',
    addedAtMs: 0,
  };

  await runPlaceCommand({
    socketPath: '/run/host.sock',
    command: { kind: 'list' },
    requestAction: () =>
      Promise.resolve({
        kind: 'answered',
        answer: { kind: 'done', value: { places: [place], nextAfter: null } },
      }),
    print: (line) => {
      lines.push(line);
    },
  });

  expect(lines.join('')).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);

  expect(lines.map((line): unknown => JSON.parse(line))).toStrictEqual([
    { kind: 'listed', places: [place] },
  ]);
});
