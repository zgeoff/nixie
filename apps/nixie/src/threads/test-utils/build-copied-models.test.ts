import { expect, test } from 'bun:test';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildCopiedModels } from './build-copied-models.ts';

async function setupTest() {
  const outside = createOutsideStorage();
  const models = buildCopiedModels(outside);
  const vault = secrets.create({ alsoKnown: new Set() });

  const testHost = await startTestHost({ features: [models.feature], services: [vault] });

  const read = testHost.host.readPorts;

  return {
    outside,
    turnOn: () => testHost.capability().act('models.keep-copies', { forHours: 'always' }),
    send: (requestID: string, body: string) =>
      models.keepCopy(
        {
          feature: 'garden',
          threadID: 'bed',
          requestID,
          url: 'https://models.garden.test/v1',
          body: new TextEncoder().encode(body),
          sources: [],
        },
        { read, write: testHost.host.writePorts },
      ),
    readBodies: () => models.readBodies(read),
  };
}

test('it opens each request that was kept, the oldest first', async () => {
  const ctx = await setupTest();

  await ctx.turnOn();
  await ctx.send('first', 'Water the beans.');
  await ctx.send('second', 'And the peas.');

  const bodies = await ctx.readBodies();

  expect([...bodies]).toStrictEqual([
    ['copy 1', 'Water the beans.'],
    ['copy 2', 'And the peas.'],
  ]);
});

test('it throws on a copy that does not open', async () => {
  const ctx = await setupTest();

  ctx.outside.held.set('first', new Uint8Array(64));

  await expect(ctx.readBodies()).rejects.toThrow('stayed and does not open');
});
