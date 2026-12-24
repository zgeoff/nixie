import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

test('it says what to paste when a provider that takes a key gets none', async () => {
  const secretsService = secrets.create({ alsoKnown: new Set() });
  const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const testHost = await startTestHost({ features: [models.feature], services: [secretsService] });
  const refused = await testHost.capability().actByName('models.connect', { provider: 'orchard' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'needs-key', asks: 'Paste a key from the test.' },
  });
});
