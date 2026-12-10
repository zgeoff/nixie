import { expect, test } from 'bun:test';
import { startGoogleConnections } from '@heynixie/connections/test-utils';
import { readRulesInForce, runInForceSeedInTransaction } from '@heynixie/definitions';
import { readRecords } from '@heynixie/log/records';
import { readPlaces, writePlaceMarked } from '@heynixie/policy/place';
import invariant from 'tiny-invariant';
import { buildTestClient } from '../test-utils/build-test-client';
import { buildTestPlaceContext } from '../test-utils/build-test-place-context';
import { createDeviceSession } from '../test-utils/create-device-session';
import type { SeededPasskey } from '../test-utils/seed-passkey';
import { seedPasskey } from '../test-utils/seed-passkey';
import { startTestAPI } from '../test-utils/start-test-api';
import { startTestAPIDefinitions } from '../test-utils/start-test-api-definitions';

type Binding = Parameters<ReturnType<typeof buildTestClient>['passkeys']['challenge']>[0]['for'];

interface AddedPlace {
  readonly clientActionID?: string;
  readonly place: string;
  readonly trust: 'blocked' | 'known' | 'read' | 'act';
  readonly name?: string;
}

async function setupTest() {
  const origin = 'https://nixie.example.org';

  const api = await startTestAPI();
  const definitions = await startTestAPIDefinitions(api);

  api.setPlaceSeed(async (tx) => {
    const seeded = await runInForceSeedInTransaction(tx, definitions.context.inForceSeed);

    if (seeded.status === 'refused') {
      throw seeded.error;
    }
  });

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token, origin);
  let held: Promise<SeededPasskey> | null = null;
  const registerPasskey = () => seedPasskey(api.context, { caller: laptop.caller, origin });
  const readPasskey = () => (held ??= registerPasskey());

  const sign = async (passkey: SeededPasskey, binding: Binding) => {
    const issued = await client.passkeys.challenge({ for: binding });

    return passkey.authenticator.assert(issued.options, { origin });
  };

  return {
    api,
    client,
    origin,

    // adds a place as the page does: a block needs no tap, and any other level takes one
    readPasskey,
    addPlace: async (input: AddedPlace) => {
      const request = {
        clientActionID: input.clientActionID ?? crypto.randomUUID(),
        place: input.place,
        trust: input.trust,
        ...(input.name === undefined ? {} : { name: input.name }),
      };

      if (input.trust === 'blocked') {
        return client.places.add(request);
      }

      const passkey = await readPasskey();

      const assertion = await sign(passkey, {
        kind: 'place',
        action: 'add',
        target: input.place,
        trust: input.trust,
      });

      return client.places.add({ ...request, passkey: assertion });
    },
    sign,
    readPlaces: () => readPlaces(api.context.log),
    readUsed: () => readRecords(api.context.log, { afterSequence: 0, kinds: ['passkey.used'] }),
    readTrusts: async () => {
      const listed = await client.places.list();

      return listed.places.map((place) => place.trust);
    },
    readCount: async () => {
      const stored = await readPlaces(api.context.log);

      return stored.length;
    },
    refusalOf: async (call: Promise<unknown>) => {
      try {
        return await call;
      } catch (error) {
        return error;
      }
    },
  };
}

test('#places.list lists an added entry with its kind, key, level, name and who added it', async () => {
  const ctx = await setupTest();

  await ctx.addPlace({ place: 'Library.Example.org', trust: 'read', name: 'Library' });

  const listed = await ctx.client.places.list();

  expect(listed).toStrictEqual({
    places: [
      {
        placeID: expect.toBeString(),
        shortID: expect.toBeString(),
        kind: 'site',
        key: 'library.example.org',
        subdomains: false,
        trust: 'read',
        name: 'Library',
        addedBy: 'you',
        lastUsedAt: null,
      },
    ],
  });
});

test('#places.add adds a blocked site with no passkey, and lists the key in the blocked rule', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'blocked',
  });

  const rules = await readRulesInForce(ctx.api.context.log.writer.db);

  expect({
    trusts: await ctx.readTrusts(),
    blocked: rules.find((entry) => entry.ruleID === 'place-blocked')?.rule.rule.destinations,
  }).toStrictEqual({ trusts: ['blocked'], blocked: ['example.org'] });
});

test.each(['known', 'read'] as const)(
  '#places.add refuses an add at %s with no assertion, and adds nothing',
  async (trust) => {
    const ctx = await setupTest();

    await ctx.readPasskey();

    const outcome = await ctx.refusalOf(
      ctx.client.places.add({ clientActionID: crypto.randomUUID(), place: 'example.org', trust }),
    );

    expect({ outcome, held: await ctx.readPlaces() }).toMatchObject({
      outcome: { code: 'PASSKEY_REQUIRED' },
      held: [],
    });
  },
);

test.each(['known', 'read'] as const)(
  '#places.add adds a site at %s on an assertion bound to that add',
  async (trust) => {
    const ctx = await setupTest();

    await ctx.addPlace({ place: 'example.org', trust });

    const trusts = await ctx.readTrusts();

    expect(trusts).toStrictEqual([trust]);
  },
);

test('#places.add refuses an add at act with no assertion, and adds nothing', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: 'example.org',
      trust: 'act',
    }),
  );

  expect({ outcome, held: await ctx.readPlaces() }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    held: [],
  });
});

test('#places.add refuses an add at act when no passkey is registered', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: 'example.org',
      trust: 'act',
    }),
  );

  expect(outcome).toMatchObject({ code: 'NO_PASSKEY' });
});

test('#places.add adds a site at act on an assertion bound to that add, and lists it in the read and act rules', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  const added = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'act',
    passkey: await ctx.sign(passkey, {
      kind: 'place',
      action: 'add',
      target: 'example.org',
      trust: 'act',
    }),
  });

  const listed = await ctx.client.places.list();
  const rules = await readRulesInForce(ctx.api.context.log.writer.db);

  const destinations = (id: string) =>
    rules.find((entry) => entry.ruleID === id)?.rule.rule.destinations;

  expect({
    held: listed.places.map((place) => [place.placeID, place.trust]),
    read: destinations('place-read'),
    act: destinations('place-act'),
  }).toStrictEqual({
    held: [[added.placeID, 'act']],
    read: ['example.org'],
    act: ['@self', 'example.org'],
  });
});

test('#places.add refuses an assertion that was bound to another place', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  const outcome = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: 'example.org',
      trust: 'act',
      passkey: await ctx.sign(passkey, {
        kind: 'place',
        action: 'add',
        target: 'other.example.net',
        trust: 'act',
      }),
    }),
  );

  expect(outcome).toMatchObject({ code: 'PASSKEY_FAILED', data: { reason: 'binding' } });
});

test('#places.add takes the passkey check for a trust, and not for a block', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  const wide = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: '*.example.org',
      trust: 'read',
    }),
  );

  await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: '*.example.net',
    trust: 'blocked',
  });

  expect({ wide, held: await ctx.readTrusts() }).toMatchObject({
    wide: { code: 'PASSKEY_REQUIRED' },
    held: ['blocked'],
  });
});

test('#places.add refuses text that names no place, and a key that another entry holds', async () => {
  const ctx = await setupTest();

  await ctx.addPlace({ place: 'example.org', trust: 'known' });

  const invalid = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: 'not a place',
      trust: 'known',
    }),
  );

  const held = await ctx.refusalOf(
    ctx.addPlace({ place: 'https://www.example.org/page', trust: 'read' }),
  );

  expect({ invalid, held }).toMatchObject({
    invalid: { code: 'INVALID_PLACE' },
    held: { code: 'KEY_REFUSED', data: { fault: 'key_held' } },
  });
});

test('#places.add answers a repeated client action with the first result and writes one entry', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  const first = await ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known' });
  const second = await ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known' });

  expect({
    same: second.placeID === first.placeID,
    count: await ctx.readCount(),
  }).toStrictEqual({
    same: true,
    count: 1,
  });
});

test('#places.add refuses a client action ID that another action used', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  await ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known' });

  const outcome = await ctx.refusalOf(
    ctx.addPlace({ clientActionID, place: 'example.net', trust: 'read' }),
  );

  expect(outcome).toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
});

test('#places.add refuses every change while the assistant acts in a browser, and lists still', async () => {
  const ctx = await setupTest();
  const added = await ctx.addPlace({ place: 'example.org', trust: 'known' });

  ctx.api.setActing(true);

  const refusedAdd = await ctx.refusalOf(
    ctx.client.places.add({
      clientActionID: crypto.randomUUID(),
      place: 'example.net',
      trust: 'blocked',
    }),
  );

  const refusedChange = await ctx.refusalOf(
    ctx.client.places.change({
      clientActionID: crypto.randomUUID(),
      placeID: added.placeID,
      trust: 'blocked',
    }),
  );

  const refusedRemove = await ctx.refusalOf(
    ctx.client.places.remove({ clientActionID: crypto.randomUUID(), placeID: added.placeID }),
  );

  const refused = [refusedAdd, refusedChange, refusedRemove];

  const listed = await ctx.client.places.list();

  expect({ refused, count: listed.places.length }).toMatchObject({
    refused: [{ code: 'BROWSER_ACT' }, { code: 'BROWSER_ACT' }, { code: 'BROWSER_ACT' }],
    count: 1,
  });
});

test('#places.change raises a place to act only on an assertion bound to the change', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  // marked outside the page, so no tap of this session covers the raise
  const marked = await writePlaceMarked(
    buildTestPlaceContext(ctx.api.context.log, ctx.api.context.definitions),
    { destination: 'example.org', name: null, addedBy: 'you' },
  );

  invariant(marked.status === 'marked', 'the place is marked');

  const added = { placeID: marked.placeID };

  const without = await ctx.refusalOf(
    ctx.client.places.change({
      clientActionID: crypto.randomUUID(),
      placeID: added.placeID,
      trust: 'act',
    }),
  );

  await ctx.client.places.change({
    clientActionID: crypto.randomUUID(),
    placeID: added.placeID,
    trust: 'act',
    passkey: await ctx.sign(passkey, {
      kind: 'place',
      action: 'change',
      target: added.placeID,
      trust: 'act',
    }),
  });

  expect({ without, trust: await ctx.readTrusts() }).toMatchObject({
    without: { code: 'PASSKEY_REQUIRED' },
    trust: ['act'],
  });
});

test('#places.change lowers a level, blocks a place and renames one with no passkey', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  const added = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'act',
    passkey: await ctx.sign(passkey, {
      kind: 'place',
      action: 'add',
      target: 'example.org',
      trust: 'act',
    }),
  });

  await ctx.client.places.change({
    clientActionID: crypto.randomUUID(),
    placeID: added.placeID,
    trust: 'read',
    name: 'Example',
  });

  const lowered = await ctx.client.places.list();

  const afterLower = lowered.places.map((place) => [place.trust, place.name]);

  await ctx.client.places.change({
    clientActionID: crypto.randomUUID(),
    placeID: added.placeID,
    trust: 'blocked',
  });

  expect({ afterLower, final: await ctx.readTrusts() }).toStrictEqual({
    afterLower: [['read', 'Example']],
    final: ['blocked'],
  });
});

test('#places.change takes the passkey check to unblock a place, to any level', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  const added = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'blocked',
  });

  const outcome = await ctx.refusalOf(
    ctx.client.places.change({
      clientActionID: crypto.randomUUID(),
      placeID: added.placeID,
      trust: 'known',
    }),
  );

  expect({ outcome, trust: await ctx.readTrusts() }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    trust: ['blocked'],
  });
});

test('#places.change refuses a place that no entry has', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.refusalOf(
    ctx.client.places.change({
      clientActionID: crypto.randomUUID(),
      placeID: crypto.randomUUID(),
      trust: 'read',
    }),
  );

  expect(outcome).toMatchObject({ code: 'NOT_FOUND' });
});

test('#places.remove removes an entry that is not blocked with no passkey', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  const added = await ctx.addPlace({ place: 'example.org', trust: 'read' });

  await ctx.client.places.remove({ clientActionID: crypto.randomUUID(), placeID: added.placeID });

  const listed = await ctx.client.places.list();

  expect(listed).toStrictEqual({ places: [] });
});

test('#places.remove takes the passkey check for a blocked entry', async () => {
  const ctx = await setupTest();

  await ctx.readPasskey();

  const added = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'blocked',
  });

  const outcome = await ctx.refusalOf(
    ctx.client.places.remove({ clientActionID: crypto.randomUUID(), placeID: added.placeID }),
  );

  expect({ outcome, count: await ctx.readCount() }).toMatchObject({
    outcome: { code: 'PASSKEY_REQUIRED' },
    count: 1,
  });
});

test('#places.change lets one tap cover a second check of the same session', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  const first = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.org',
    trust: 'act',
    passkey: await ctx.sign(passkey, {
      kind: 'place',
      action: 'add',
      target: 'example.org',
      trust: 'act',
    }),
  });

  const second = await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: 'example.net',
    trust: 'act',
  });

  expect({ first: first.placeID.length > 0, second: second.placeID.length > 0 }).toStrictEqual({
    first: true,
    second: true,
  });
});

test('#places.add refuses a client action ID that another add used for another destination at the same level', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  await ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known' });

  const outcome = await ctx.refusalOf(
    ctx.addPlace({ clientActionID, place: 'example.net', trust: 'known' }),
  );

  expect(outcome).toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
});

test('#places.add refuses a client action ID that another add used for the same destination under another name', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  await ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known', name: 'Ann' });

  const outcome = await ctx.refusalOf(
    ctx.addPlace({ clientActionID, place: 'example.org', trust: 'known', name: 'Bea' }),
  );

  expect(outcome).toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
});

test('#places.add keeps the submitted text out of the record that a passkey use leaves', async () => {
  const ctx = await setupTest();
  const passkey = await ctx.readPasskey();

  await ctx.client.places.add({
    clientActionID: crypto.randomUUID(),
    place: '*.example.org',
    trust: 'act',
    passkey: await ctx.sign(passkey, {
      kind: 'place',
      action: 'add',
      target: '*.example.org',
      trust: 'act',
    }),
  });

  const used = await ctx.readUsed();

  expect(used.map((read) => read.record.payload)).toStrictEqual([
    { passkeyID: passkey.passkeyID, binding: { kind: 'place', action: 'add', trust: 'act' } },
  ]);
});

test('#places.list lists the address of a connected Google account at self', async () => {
  const ctx = await setupTest();

  const google = await startGoogleConnections({
    sharedLog: { log: ctx.api.context.log, dataDir: ctx.api.dataDir },
  });

  await google.connect('code-work');

  const listed = await ctx.client.places.list();

  expect(listed).toStrictEqual({
    places: [
      {
        placeID: expect.toBeString(),
        shortID: 'self',
        kind: 'address',
        key: 'work@example.test',
        subdomains: false,
        trust: 'self',
        name: null,
        addedBy: 'nixie_own',
        lastUsedAt: null,
      },
    ],
  });
});

test('#places.add refuses a replay that names the place differently from the first add, after a rename', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  const added = await ctx.addPlace({
    clientActionID,
    place: 'garden.example.org',
    trust: 'known',
    name: 'Garden',
  });

  await ctx.client.places.change({
    clientActionID: crypto.randomUUID(),
    placeID: added.placeID,
    name: 'Orchard',
  });

  const outcome = await ctx.refusalOf(
    ctx.addPlace({
      clientActionID,
      place: 'garden.example.org',
      trust: 'known',
      name: 'Orchard',
    }),
  );

  expect(outcome).toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
});
