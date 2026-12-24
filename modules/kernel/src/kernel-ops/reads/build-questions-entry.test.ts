import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling } from '../../types.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';

async function setupTest() {
  const garden = buildTestGarden({ label: 'a bed' });
  const judged: PolicyInput[] = [];

  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const kind = input.operation === 'garden.plant' ? 'ask' : 'allow';

    return Promise.resolve({ kind, reason: { text: `ruled on ${input.operation}`, credits: [] } });
  };

  const host = await startTestHost({ features: [garden], policy, startMs: 1_000_000 });

  return { judged, capability: host.capability() };
}

test('#kernel.questions lists the question an asked action raised', async () => {
  const ctx = await setupTest();
  const asked = await ctx.capability.act('garden.plant', { name: 'herbs' });

  invariant(asked.kind === 'asked', 'the policy asks before planting');

  const listed = await ctx.capability.act('kernel.questions', { state: 'open' });

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      {
        id: asked.questionID,
        shortID: asked.shortID,
        actionID: asked.actionID,
        operation: 'garden.plant',
        actorID: 'owner',
        cause: [],
        reason: {
          kind: 'ruling',
          reason: { text: 'ruled on garden.plant', credits: [] },
          sendID: null,
        },
        choices: expect.any(Array),
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Plant a bed named herbs.',
            fields: [{ label: 'Name', value: 'herbs', edit: { path: ['name'], kind: 'text' } }],
          },
          version: expect.any(String),
        },
        raisedAtMs: 1_000_000,
        askedAtMs: 1_000_000,
        expiry: null,
        laterUntilMs: null,
        state: { kind: 'open' },
      },
    ],
    sources: [],
  });
});

test('#kernel.questions leaves out questions in another state', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.plant', { name: 'herbs' });

  const listed = await ctx.capability.act('kernel.questions', { state: 'answered' });

  const value = listed.kind === 'done' ? listed.value : null;

  expect(value).toStrictEqual([]);
});

test('#kernel.questions is judged by the policy like any other operation', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('kernel.questions', {});

  expect(ctx.judged.map((input) => [input.operation, input.check.kind])).toStrictEqual([
    ['kernel.questions', 'new'],
    ['kernel.questions', 'new'],
  ]);
});
