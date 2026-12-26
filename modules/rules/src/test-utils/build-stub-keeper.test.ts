import { expect, test } from 'bun:test';
import { buildStubKeeper } from './build-stub-keeper.ts';
import { startDeskHost } from './start-desk-host.ts';

test('it puts a place on the list once the test adds it', async () => {
  const joined = new Map<string, number>();

  const desk = await startDeskHost({ placeLists: { '@known': buildStubKeeper(joined) } });

  await desk.writeRule({
    name: 'known sites',
    ruling: 'allow',
    impact: { destinations: [{ kind: 'host', in: ['@known'] }] },
  });

  const before = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  joined.set('garden.test', desk.clock.now());

  const after = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect([before.kind, after.kind]).toStrictEqual(['asked', 'done']);
});
