import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const sow = kit.operation({
    description: 'Sows a crop.',
    input: z.object({ crop: z.string() }),
    output: z.object({ crop: z.string() }),
    refusal: z.literal('no-room'),
    describeRefusal: () => 'The garden has no room.',
    impact: () => changes,
    describe: (input) => ({ sentence: `Sow ${input.crop}.`, fields: [] }),
    apply: (_tx, input) => done({ crop: input.crop }),
  });

  const weed = kit.operation({
    description: 'Weeds the garden.',
    input: z.object({ rows: z.number() }),
    output: z.number(),
    impact: () => changes,
    describe: () => ({ sentence: 'Weed the garden.', fields: [] }),
    apply: (_tx, input) => done(input.rows),
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'garden.sow': sow, 'garden.weed': weed } })],
  });

  return { host: testHost.host, owner: { id: 'owner', label: 'Owner' } };
}

test('#capability types act by the operations in its reach, with each input and result', async () => {
  const ctx = await setupTest();

  const capability = ctx.host.capability(ctx.owner, ['garden.sow']);

  const result = await capability.act('garden.sow', { crop: 'bean' });

  expectTypeOf<Parameters<typeof capability.act>[0]>().toEqualTypeOf<'garden.sow'>();
  expectTypeOf<Parameters<typeof capability.act>[1]>().toEqualTypeOf<{ crop: string }>();
  expectTypeOf(result).toEqualTypeOf<ActionResult<{ crop: string }, 'no-room'>>();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { crop: 'bean' },
    sources: [],
  });
});

test('#capability narrows to a reach inside its own, typed by the narrower reach', async () => {
  const ctx = await setupTest();

  const capability = ctx.host.capability(ctx.owner, ['garden.sow', 'garden.weed']);
  const narrowed = capability.narrow(['garden.weed'], []);

  const result = await narrowed.act('garden.weed', { rows: 3 });

  expectTypeOf<Parameters<typeof capability.narrow>[0]>().toEqualTypeOf<
    readonly ('garden.sow' | 'garden.weed')[]
  >();

  expectTypeOf<Parameters<typeof narrowed.act>[0]>().toEqualTypeOf<'garden.weed'>();
  expectTypeOf(result).toEqualTypeOf<ActionResult<number, never>>();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 3,
    sources: [],
  });
});

test('#capabilityAllExcept types act by every operation but the excluded ones', async () => {
  const ctx = await setupTest();

  const capability = ctx.host.capabilityAllExcept(ctx.owner, ['garden.sow']);

  const result = await capability.act('garden.weed', { rows: 2 });

  expectTypeOf<Parameters<typeof capability.act>[0]>().toEqualTypeOf<
    | 'garden.weed'
    | 'kernel.answer'
    | 'kernel.withdraw'
    | 'kernel.mark-seen'
    | 'kernel.questions'
    | 'kernel.activity'
    | 'kernel.result'
    | 'kernel.forget'
    | 'kernel.actors'
    | 'kernel.pause'
    | 'kernel.resume'
    | 'kernel.status'
  >();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 2,
    sources: [],
  });
});
