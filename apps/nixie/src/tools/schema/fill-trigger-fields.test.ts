import { expect, test } from 'bun:test';
import { renderHelp } from '@heynixie/scripts';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import {
  DAY_MS,
  HOUR_MS,
  START_MS,
  startChoresHost,
} from '../../triggers/test-utils/start-chores-host.ts';
import { buildScriptWords } from '../build-script-words.ts';
import { makeToolSurface } from '../make-tool-surface.ts';
import type { ToolSurfaceOptions } from '../types.ts';

async function setupTest() {
  const host = await startChoresHost();

  await host.listGarden(true);

  const options: ToolSurfaceOptions = {
    gate: null,
    shortIDs: { readShortID: () => Promise.resolve(null), resolve: () => Promise.resolve(null) },
    zone: () => 'Australia/Sydney',
    collectResultMarks: null,
    triggers: () => host.listTriggers('home'),
  };

  const capability = host.asThread('home', 'home');
  const surface = makeToolSurface(options)({ capability });

  return {
    ...host,
    capability,
    words: buildScriptWords(options),
    readOffered: async () => {
      const specs = await surface.specs();

      const create = specs.find((spec) => spec.name === 'chores_create');
      const properties = create?.inputSchema['properties'];
      const when = isRecord(properties) ? properties['when'] : null;

      invariant(isRecord(when) && Array.isArray(when['anyOf']), 'the tool offers no triggers');

      return when['anyOf'].map((branch) => {
        const fields = isRecord(branch) ? branch['properties'] : null;
        const on = isRecord(fields) ? fields['on'] : null;

        return isRecord(on) ? on['const'] : null;
      });
    },
    createChore: (input: unknown) =>
      surface.use({
        toolUseID: 'c1',
        name: 'chores_create',
        input,
        threadID: 'home',
        seen: [],
        seenMarks: [],
        signal: new AbortController().signal,
      }),
  };
}

test('it offers what the caller may wait for now, and drops what has gone', async () => {
  const ctx = await setupTest();
  const before = await ctx.readOffered();

  await ctx.act('mcp.disconnect', { server: 'garden' });

  const after = await ctx.readOffered();

  expect([before, after]).toStrictEqual([
    ['time.repeats', 'time.once', 'garden.frost'],
    ['time.repeats', 'time.once'],
  ]);
});

test('it reads a time inside a match as it reads any other', async () => {
  const ctx = await setupTest();

  const used = await ctx.createChore({
    name: 'Book a table',
    brief: 'Book it.',
    when: { on: 'time.once', match: { atMs: '2031-02-04T09:00' } },
  });

  const [chore] = await ctx.list();

  // 09:00 in Sydney.
  expect([used.isError ?? false, chore?.when?.shown]).toStrictEqual([
    false,
    `next at ${new Date(START_MS + DAY_MS - 2 * HOUR_MS).toISOString()}`,
  ]);
});

test("it puts the same list in a script's help, and reads a script's time", async () => {
  const ctx = await setupTest();

  const help = renderHelp(ctx.capability.list(), 'chores', ctx.words, 'Australia/Sydney');
  const create = ctx.capability.list().find((listing) => listing.operation === 'chores.create');

  const read = await ctx.words.resolveInput(
    create?.input,
    { when: { on: 'time.once', match: { atMs: '2031-02-04T09:00' } } },
    'Australia/Sydney',
  );

  expect(help).toContain('"garden.frost"; match: { bed: string }');
  expect(help).toContain('/* Frost is coming to a bed. */');
  expect(help).not.toContain('letters.arrived');

  expect(read).toStrictEqual({
    kind: 'translated',
    value: {
      when: { on: 'time.once', match: { atMs: START_MS + DAY_MS - 2 * HOUR_MS } },
    },
  });
});
