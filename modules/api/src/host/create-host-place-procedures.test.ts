import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { parsePlacePattern, writePlaceAddedInTransaction } from '@heynixie/policy/place';
import { createRouterClient } from '@orpc/server';
import invariant from 'tiny-invariant';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { seedPasskey } from '../test-utils/seed-passkey';
import { startTestAPI } from '../test-utils/start-test-api';
import { createHostPlaceProcedures } from './create-host-place-procedures';

async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const device = buildTestClient(api.url, laptop.token, origin);

  const host = createRouterClient(
    createHostPlaceProcedures(() => ({
      log: api.context.log,
      definitions: api.context.definitions,
      runInForce: () => Promise.resolve(),
    })),
  );

  return {
    host,
    device,
    startUnmarkBesideWildcardAdd: async (placeID: string) => {
      const key = parsePlacePattern('*.example.org');

      invariant(key !== null, 'the pattern is valid');

      const places = {
        log: api.context.log,
        definitions: api.context.definitions,
        runInForce: () => Promise.resolve(),
      };

      let unmarked: Promise<unknown> = Promise.resolve();

      await withWriteTransaction(api.context.log.writer, async (tx) => {
        unmarked = host.unmark({ placeID });

        await writePlaceAddedInTransaction(tx, places, {
          key,
          trust: 'act',
          name: null,
          addedBy: 'you',
        });
      });

      return unmarked;
    },
    addWildcardAtAct: async () => {
      const passkey = await seedPasskey(api.context, { caller: laptop.caller, origin });

      const issued = await device.passkeys.challenge({
        for: { kind: 'place', action: 'add', target: '*.example.org', trust: 'act' },
      });

      return device.places.add({
        clientActionID: crypto.randomUUID(),
        place: '*.example.org',
        trust: 'act',
        passkey: await passkey.authenticator.assert(issued.options, { origin }),
      });
    },
  };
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

test('#unmark refuses a removal that leaves a destination higher through another entry', async () => {
  const ctx = await setupTest();

  await ctx.addWildcardAtAct();

  const marked = await ctx.host.markKnown({ destination: 'forms.example.org' });

  const unmarked = ctx.host.unmark({ placeID: marked.place.placeID });

  await Promise.allSettled([unmarked]);

  expect(unmarked).rejects.toMatchObject({ code: 'RAISES_DESTINATION' });
});

test('#unmark refuses a removal when an entry that holds the destination higher commits first', async () => {
  const ctx = await setupTest();
  const marked = await ctx.host.markKnown({ destination: 'forms.example.org' });

  const unmarked = ctx.startUnmarkBesideWildcardAdd(marked.place.placeID);

  await Promise.allSettled([unmarked]);

  expect(unmarked).rejects.toMatchObject({ code: 'RAISES_DESTINATION' });
});
