import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

test('it lists the model names the caller can choose for the selected agent', async () => {
  const ctx = await startTestDistribution((parts) => {
    const models = createModels({
      providers: [buildTestProvider({ id: 'orchard' })],
      readAgentModelAccess: (_wired, request) => {
        const target = request.agentID ?? 'cedar';

        if (target === 'cedar') {
          return Promise.resolve(new Set(['swift']));
        }

        const allowed = request.actor.id === parts.owner.id && target === 'hazel';
        const names = allowed ? new Set(['steady']) : null;

        return Promise.resolve(names);
      },
    });

    return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
  });

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.owner.act('models.choose', {
    agentModels: {
      swift: { choice, about: 'For short replies.' },
      steady: { choice, about: 'For detailed checks.' },
    },
  });

  expect([
    await ctx.assistant.act('models.list', {}),
    await ctx.owner.act('models.list', { agentID: 'hazel' }),
    await ctx.assistant.attempt('models.list', { agentID: 'hazel' }),
  ]).toStrictEqual([
    { models: [{ name: 'swift', about: 'For short replies.' }] },
    { models: [{ name: 'steady', about: 'For detailed checks.' }] },
    expect.objectContaining({ kind: 'refused', refusal: { kind: 'agent-unavailable' } }),
  ]);
});
