import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

function setupTest() {
  return startTestDistribution(() => {
    const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

    return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
  });
}

test('it says what to paste when a provider that takes a key gets none', async () => {
  const ctx = await setupTest();
  const refused = await ctx.owner.attempt('models.connect', { provider: 'orchard', label: 'Leaf' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'needs-key', asks: 'Paste a key from the test.' },
  });
});
