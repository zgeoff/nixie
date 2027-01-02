import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest() {
  const provider = buildTestProvider({ id: 'fern' });

  const create = () => {
    const models = createModels({ providers: [provider] });

    return {
      models,
      feature: models.withInspection(EMPTY_MODEL_INSPECTION),
      service: secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() }),
    };
  };

  const first = create();

  const host = await startTestHost({ features: [first.feature], services: [first.service] });

  const connected = await host
    .capability()
    .act('models.connect', { provider: 'fern', label: 'Ferns', key: 'mint-orchid-flower' });

  invariant(connected.kind === 'done');

  const connectionID = connected.value.connectionID;

  return {
    // The events of an account that an earlier release brought over, with its own permission.
    writeImported: () =>
      host.write(first.feature, async (tx) => {
        await tx.append({
          kind: 'models.use-allowed',
          subject: tx.newSubject('models.permission'),
          clear: {
            connectionID,
            purpose: 'conversation',
            actionID: connected.actionID,
            importedEventID: 'event-1',
          },
          payload: {
            sites: {
              origins: ['https://fern.test'],
              methods: ['POST'],
              placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
            },
          },
        });

        await tx.append({
          kind: 'models.account-imported',
          subject: tx.newSubject('models.import'),
          clear: { slot: 'text/fern', subjectID: 'provider-1', connectionID },
        });
      }),
    rebuild: async () => {
      await seedStaleProjections(host.store);

      const next = create();

      const rebuilt = await host.restart([next.feature], [next.service]);

      return {
        connectionID,
        permission: (operation: 'models.allow' | 'models.revoke') =>
          rebuilt.capability().actByName(operation, { connectionID, purpose: 'conversation' }),
        readPending: () =>
          rebuilt.host.readPorts((wired) =>
            next.models.readModel(wired, {
              role: 'conversation',
              inTurn: { provider: 'fern', model: 'pear-1', effort: 'medium' },
            }),
          ),
      };
    },
  };
}

test('it resumes an earlier turn only with the imported permission that covered it', async () => {
  const ctx = await setupTest();

  await ctx.writeImported();

  const rebuilt = await ctx.rebuild();
  const active = await rebuilt.readPending();

  await rebuilt.permission('models.revoke');
  await rebuilt.permission('models.allow');

  const next = await rebuilt.readPending();

  expect(active).toMatchObject({
    kind: 'ready',
    choice: { connectionID: rebuilt.connectionID, grantID: expect.any(String) },
  });

  expect(next).toMatchObject({
    kind: 'waiting',
    requiresNewTurn: true,
    text: expect.stringContaining('Interrupt'),
  });
});
