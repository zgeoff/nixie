import { expect, test } from 'bun:test';
import { z } from 'zod';
import { allowAll } from '../authoring/allow-all.ts';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyOperation } from '../types.ts';

async function setupTest() {
  // The tools a kiosk has now, which a test changes as it goes.
  const tools = new Map<string, AnyOperation>();

  const kit = defineFeature<object>()({ name: 'kiosk', subjects: {}, migrations: [] });

  const build = (toolName?: string): AnyOperation =>
    kit.operation({
      description: 'Says hello.',
      ...(toolName === undefined ? {} : { toolName }),
      input: z.object({}),
      output: z.string(),
      impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Say hello', fields: [] }),
      apply: () => done('hello'),
    });

  const feature = kit.feature({
    operations: {
      'kiosk.greet': build(),
      'kiosk.tools': kit.changing({
        list: () => [...tools.keys()],
        find: (name) => tools.get(name) ?? null,
      }),
    },
  });

  const testHost = await startTestHost({ features: [feature], policy: allowAll });

  return {
    tools,
    build,
    capability: testHost.capability(['kiosk.greet', 'kiosk.tools']),
    effects: testHost.host.effects,
  };
}

test('it offers an operation from the moment it comes, and no more once it goes', async () => {
  const ctx = await setupTest();

  const names = () => ctx.capability.list().map((listing) => listing.operation);
  const before = names();

  ctx.tools.set('stall.wave', ctx.build());

  const during = names();

  const acted = await ctx.capability.actUnchecked('stall.wave', {});

  const effects = ctx.effects().get('stall.wave');

  ctx.tools.delete('stall.wave');

  expect({
    before,
    during,
    acted: acted.kind,
    effects,
    after: names(),
    gone: await ctx.capability.actUnchecked('stall.wave', {}),
  }).toStrictEqual({
    before: ['kiosk.greet'],
    during: ['kiosk.greet', 'stall.wave'],
    acted: 'done',
    effects: ['stall.wave'],
    after: ['kiosk.greet'],
    gone: { kind: 'unreachable', operation: 'stall.wave' },
  });
});

test.each([
  ['the name of one of nixie’s own', 'kiosk.greet', undefined],
  ['the first word of a feature', 'kiosk.wave', undefined],
  ['the first word of the kernel', 'kernel.answer', undefined],
  ['a tool name that one of nixie’s own has', 'stall.wave', 'kiosk_greet'],
  ['a tool name no model takes', 'stall.Wave', undefined],
  ['no first word', 'wave', undefined],
] as const)('it leaves out an operation that comes with %s', async (_case, name, toolName) => {
  const ctx = await setupTest();

  ctx.tools.set(name, ctx.build(toolName));

  expect(ctx.capability.list().map((listing) => listing.operation)).toStrictEqual(['kiosk.greet']);
});

test('it lets nothing act under the row itself', async () => {
  const ctx = await setupTest();
  const acted = await ctx.capability.actUnchecked('kiosk.tools', {});

  expect(acted).toStrictEqual({
    kind: 'unreachable',
    operation: 'kiosk.tools',
  });
});
