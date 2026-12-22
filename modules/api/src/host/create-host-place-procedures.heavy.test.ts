import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { buildTestPlaceContext } from '../test-utils/build-test-place-context';
import { startTestAPI } from '../test-utils/start-test-api';
import { createHostPlaceProcedures } from './create-host-place-procedures';

async function setupTest() {
  const api = await startTestAPI();

  const host = createRouterClient(
    createHostPlaceProcedures(() =>
      buildTestPlaceContext(api.context.log, api.context.definitions),
    ),
  );

  return { host };
}

test('#unmark removes a place at known', async () => {
  const ctx = await setupTest();
  const marked = await ctx.host.markKnown({ destination: 'sam@example.org' });
  const unmarked = await ctx.host.unmark({ placeID: marked.place.placeID });
  const listed = await ctx.host.list();

  expect({ unmarked, listed }).toStrictEqual({
    unmarked: { placeID: marked.place.placeID },
    listed: [],
  });
});

test('#markKnown lists the place at the known level, with its mark and no place rule', async () => {
  const ctx = await setupTest();
  const marked = await ctx.host.markKnown({ destination: 'sam@example.org', name: 'Sam' });

  expect(marked.place).toMatchObject({ key: 'sam@example.org', trust: 'known', name: 'Sam' });
});

test('#unmark refuses an ID that no place at known holds', async () => {
  const ctx = await setupTest();

  const unmarked = ctx.host.unmark({ placeID: crypto.randomUUID() });

  await Promise.allSettled([unmarked]);

  await expect(unmarked).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
