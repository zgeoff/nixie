import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tides = await host.addWidget({ name: 'Tides' });

  return { ...host, ...tides };
}

test('it refuses a widget with an active instance that no screen shows', async () => {
  const ctx = await setupTest();
  const refused = await ctx.conversation.act('screens.retire', { widgetID: ctx.widgetID });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'in-use', places: ['Tides one is not retired'] },
  });
});

test('it retires a widget once its instances are retired', async () => {
  const ctx = await setupTest();

  await ctx.conversation.run('screens.retire', { instanceID: ctx.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: ctx.widgetID });

  const listed = await ctx.conversation.run('screens.list-widgets', { includeRetired: true });

  expect(listed).toMatchObject([{ isRetired: true, instances: [{ isRetired: true }] }]);
});
