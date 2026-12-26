import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { buildMenuSurface } from '../loop/test-utils/build-menu-surface.ts';
import { buildToolStep } from '../loop/test-utils/build-tool-step.ts';
import { createSurfaceHost } from '../loop/test-utils/create-surface-host.ts';
import type { InstructionGate, ToolStep, ToolSurface, ToolUse } from '../types.ts';
import { openSurfaces } from './open-surfaces.ts';
import type { AgentSurface, ToolListOptions } from './types.ts';

async function setupTest() {
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });
  const dug: string[] = [];

  // The tools that fail to say whether they are offered.
  const lost = new Set<string>();

  const buildDig = (tool: string) =>
    kit.operation({
      isOffered: () =>
        lost.has(tool) ? Promise.reject(new Error(`the ${tool} is lost`)) : Promise.resolve(true),
      description: `Digs with a ${tool}.`,
      input: z.strictObject({}),
      output: z.string(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Digs a bed.', fields: [] }),
      apply: () => {
        dug.push(tool);

        return done(tool);
      },
    });

  const garden = kit.feature({
    operations: { 'garden.spade': buildDig('spade'), 'garden.fork': buildDig('fork') },
  });

  const offerFailures: unknown[] = [];

  const testHost = await startTestHost({
    features: [garden],
    log: (event, fields) => {
      if (event === 'kernel.offer_failed') {
        offerFailures.push(fields?.['operation']);
      }
    },
  });

  const capability = testHost.capability(['garden.spade', 'garden.fork']);

  // Keeps its keys, as a thread's step does.
  const step: ToolStep = {
    ...buildToolStep({ threadID: 'thread-1', capability }),
    act: (key, operation, input) => capability.actByName(operation, input, { once: key }),
    findAction: (key, operation) => capability.findAction(operation, key),
  };

  return {
    dug,
    lost,
    offerFailures,
    readTools: (tools: ToolSurface) =>
      testHost.host.readPorts((wired) => tools.readTools({ wired, canLoad: true, carried: [] })),
    buildUse: (name: string): ToolUse => ({
      threadID: 'thread-1',
      toolUseID: 'use-1',
      name,
      input: {},
      seen: [],
      seenItems: [],
      loaded: null,
      signal: new AbortController().signal,
    }),
    spade: buildMenuSurface({ operation: 'garden.spade', toolName: 'garden_spade', input: {} }),
    fork: buildMenuSurface({ operation: 'garden.fork', toolName: 'garden_fork', input: {} }),
    open: (
      surfaces: readonly AgentSurface[],
      gate?: InstructionGate,
      listOptions?: ToolListOptions,
    ) =>
      openSurfaces(
        createSurfaceHost({ host: testHost.host, findListing: capability.findListing }),
        { ownerName: 'Robin', startsLoaded: 'all', ...(gate === undefined ? {} : { gate }) },
        surfaces,
      ).forStep(step, listOptions),
  };
}

test('it neither lists nor runs an operation that another surface keeps to itself', async () => {
  const ctx = await setupTest();

  const keeper = { ...ctx.spade, operations: ['garden.fork'] };
  const tools = ctx.open([ctx.fork, keeper]);

  const listed = await ctx.readTools(tools);
  const used = await tools.use(ctx.buildUse('menu_pick'));

  expect({
    listed: listed.loaded.map((tool) => tool.description),
    used,
    dug: ctx.dug,
  }).toStrictEqual({
    listed: ['garden_spade'],
    used: expect.objectContaining({ text: 'You have no tool named garden_fork.' }),
    dug: [],
  });
});

test('it gives a name that two surfaces use to the first of them', async () => {
  const ctx = await setupTest();

  const tools = ctx.open([ctx.spade, ctx.fork]);

  const listed = await ctx.readTools(tools);

  await tools.use(ctx.buildUse('menu_pick'));

  expect({ count: listed.loaded.length, dug: ctx.dug }).toStrictEqual({ count: 1, dug: ['spade'] });
});

test('it logs an operation that fails to say whether it is offered once for the listing of each surface', async () => {
  const ctx = await setupTest();

  ctx.lost.add('fork');

  await ctx.readTools(ctx.open([ctx.spade, ctx.fork]));

  expect(ctx.offerFailures).toStrictEqual(['garden.fork', 'garden.fork']);
});

test('it puts what a tool can call in its description for a runner whose tools stay fixed', async () => {
  const ctx = await setupTest();

  const run = {
    name: 'shed_run',
    description: 'Runs a program.',
    inputSchema: {},
    catalog: { text: 'It can call garden.spade.', names: ['garden.spade'] },
  };

  const refuseUse = () => Promise.reject(new Error(`nothing calls ${run.name}`));

  const program: AgentSurface = {
    operations: [],
    open: () => ({
      forStep: () => ({
        has: () => true,
        readTools: () => Promise.resolve({ loaded: [run], carried: [], groups: [] }),
        use: refuseUse,
        findOperationName: () => null,
      }),
    }),
  };

  const listed = await ctx.readTools(ctx.open([program], undefined, { list: 'fixed' }));

  expect(listed.loaded).toStrictEqual([
    {
      name: 'shed_run',
      description: 'Runs a program.\n\nIt can call garden.spade.',
      inputSchema: {},
    },
  ]);
});

test('it says that a model with no surface has no such tool', async () => {
  const ctx = await setupTest();
  const used = await ctx.open([]).use(ctx.buildUse('garden_spade'));

  expect(used).toMatchObject({ text: 'You have no tool named garden_spade.' });
});

test('it refuses a surface that keeps an operation nobody brings', async () => {
  const ctx = await setupTest();

  expect(() => ctx.open([{ ...ctx.spade, operations: ['garden.hoe'] }])).toThrow(
    'a surface keeps garden.hoe to itself, which no feature brings',
  );
});

test('it asks the instruction gate before it runs a use of any surface', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  const tools = ctx.open([ctx.spade], (query) => {
    asked.push(`${query.operation} as ${query.name}`);

    return Promise.resolve({
      kind: 'stop',
      text: 'Read this first: keep off the bulbs.',
      sources: [],
      shownItems: [],
    });
  });

  const used = await tools.use(ctx.buildUse('menu_pick'));

  expect({ asked, text: used.text, dug: ctx.dug }).toStrictEqual({
    asked: ['garden.spade as garden_spade'],
    text: 'Read this first: keep off the bulbs.',
    dug: [],
  });
});

test('it gives the result of a use that ran before a restart, whatever instructions came since', async () => {
  const ctx = await setupTest();
  const first = await ctx.open([ctx.spade]).use(ctx.buildUse('menu_pick'));

  const tools = ctx.open([ctx.spade], () =>
    Promise.resolve({ kind: 'stop', text: 'Keep off the bulbs.', sources: [], shownItems: [] }),
  );

  const again = await tools.use(ctx.buildUse('menu_pick'));

  expect({ again, dug: ctx.dug }).toStrictEqual({ again: first, dug: ['spade'] });
});
