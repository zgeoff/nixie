import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import type { TapPurpose } from '@heynixie/devices';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { VaultOptions } from '@heynixie/vault';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createCheckoutSite } from '../computer/test-utils/create-checkout-site.ts';
import { startComputerJourney } from '../computer/test-utils/start-computer-journey.ts';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost();

  const nixie = testHost.nixie;

  const conversation = nixie.host.capability(nixie.actors.assistant, ['rules.propose-mandate'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  return {
    proposeMandate: (until: number) =>
      conversation.act('rules.propose-mandate', {
        title: 'Garden notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        until,
      }),
  };
}

test('it refuses a mandate the conversation proposes past 24 hours', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.proposeMandate(Date.parse('2100-01-01T00:00:00Z'));

  expect(proposed).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'expires_beyond_max',
      message: expect.stringContaining('at most 24 hours'),
    },
  });
});

test('it takes the longest mandate and the times a card returns from the settings of a start', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-rule-settings-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
      NIXIE_MANDATES_MAX_HOURS: '2',
      NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: '90',
      NIXIE_APPROVALS_DEFER_EVENING_AT: '19:30',
    }).settings,
    'start',
  );

  invariant(picked.kind === 'picked', 'the settings are complete');

  const started = await startNixieHost(picked.settings, {
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
  });

  invariant(started.kind === 'started', 'the host did not start');

  const nixie = started.nixie;

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const proposed = await nixie.host
    .capability(nixie.actors.assistant, ['rules.propose-mandate'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('rules.propose-mandate', {
      title: 'Garden notes',
      rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      until: Date.now() + 3 * 60 * 60 * 1000,
    });

  const times = await nixie.you.act('rules.read-later-times', {});

  expect({ proposed, times }).toMatchObject({
    proposed: {
      kind: 'refused',
      refusal: {
        code: 'expires_beyond_max',
        message: expect.stringContaining('at most 2 hours'),
      },
    },
    times: {
      kind: 'done',
      value: { afterMinutes: 90, eveningAt: '19:30', morningAt: '08:00' },
    },
  });
});

test('it gives the vault no passkey reads of devices until devices is given the hooks of the vault', () => {
  type PasskeyReads = Pick<VaultOptions, 'isPasskeyLive' | 'hasPasskeyEnded'>;

  const plan = {
    sessionKinds: listSessionKinds(buildMockActors(), false),
    origin: 'https://nixie.example',
    transport: 'http',
  };

  const alone = createDevices(plan);

  const connected = createDevices({
    ...plan,
    passkeyHooks: {
      onAdded: () => Promise.resolve(),
      onEnd: () => Promise.resolve(),
      readNeeds: () => Promise.resolve([]),
    },
  });

  expectTypeOf(alone).not.toExtend<PasskeyReads>();
  expectTypeOf(connected).toExtend<PasskeyReads>();
});

test('it pays with a locked card once one tap approves the payment, and not before', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-locked-card-'));

  const journey = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock: systemClock,
    webDir: null,
    replies: [],
  });

  onTestFinished(async () => {
    await journey.stop();

    rmSync(folder, { recursive: true, force: true });
  });

  const nixie = journey.nixie;
  const site = createCheckoutSite(journey.desktop);

  const session = await signInDevice(nixie, 'Greenhouse tablet');

  const sessionID = session.sessionID;
  const you = nixie.youOn(sessionID);
  const passkeys = nixie.devices.passkeys;
  const by = { kind: 'sign-in-code' } as const;

  const begun = await passkeys.begin({ sessionID, by, endsOthers: false });

  invariant(begun.kind === 'begun', `the passkey ended ${begun.kind}`);

  const authenticator = await createTestAuthenticator();

  const passkey = await passkeys.finish({
    sessionID,
    clientActionID: 'passkey-1',
    response: await authenticator.register(begun.options, { origin: journey.url }),
    label: null,
  });

  invariant(passkey.kind === 'added', `the passkey ended ${passkey.kind}`);

  const passkeyID = passkey.passkeyID;

  const tap = async (operation: string) => {
    const purpose: TapPurpose = { kind: 'act', operation, inputDigest: operation };

    const asked = await nixie.devices.taps.ask({ sessionID, purpose });

    invariant(asked.kind === 'asked', `the tap ended ${asked.kind}`);

    const evidence = await authenticator.assert(asked.options, { origin: journey.url });
    const tapped = await nixie.devices.taps.verify({ sessionID, purpose, evidence });

    invariant(tapped.kind === 'tapped', `the tap ended ${tapped.kind}`);

    return tapped.presence;
  };

  const client = createTestLockClient();

  const setUp = await nixie.tapKeys.readNeeds({ operation: 'vault.set-up-lock', input: {} });

  invariant(setUp, 'a set-up needs the salt');

  const locks = await you.act(
    'vault.set-up-lock',
    {
      publicKey: client.publicKey,
      passkeyID,
      copy: client.sealCopy(client.privateKey, { kind: 'passkey', passkeyID }, setUp.salt),
      recoveryCopy: client.sealCopy(
        client.privateKey,
        { kind: 'recovery', code: 'moss-and-fern' },
        setUp.salt,
      ),
    },
    { presence: await tap('vault.set-up-lock') },
  );

  invariant(locks.kind === 'done', `the locks ended ${locks.kind}`);

  const added = await you.act('vault.add', {
    kind: 'card',
    label: 'Garden card',
    number: '4000 0000 0000 0002',
    expiry: '09/31',
    code: '123',
  });

  invariant(added.kind === 'done', `the card ended ${added.kind}`);

  await you.act('vault.lock', { entryID: added.value.entryID });

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['computer.browser-open', 'wallet.pay'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const opened = await assistant.act('computer.browser-open', { url: site.address });

  invariant(opened.kind === 'done', `the page ended ${opened.kind}`);

  const asked = await assistant.act('wallet.pay', {
    viewID: opened.value.viewID,
    submit: 'E7',
    amount: { value: '12.50', currency: 'EUR' },
    item: 'two trays of seedlings',
  });

  const listed = await you.act('kernel.questions', { state: 'open' });

  const question = listed.kind === 'done' ? listed.value[0] : undefined;

  invariant(asked.kind === 'asked' && question?.description.kind === 'drawn', 'a card waits');

  const approval = {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  };

  const untapped = await you.act('kernel.answer', approval);

  const chargesBefore = site.charges.length;

  const needs = await nixie.tapKeys.readNeeds({ operation: 'kernel.answer', input: approval });

  invariant(needs?.opens, 'the approval opens the lock of the card');

  const key = client.openSealedKey(needs.opens.sealedKey, client.privateKey);

  invariant(key !== null, 'the private half opens the key of the lock');

  const presence = await tap('kernel.answer');

  await nixie.tapKeys.run(
    { keyID: needs.opens.keyID, key, passkeyID },
    needs.for,
    async (noteAction) => {
      const answered = await you.act('kernel.answer', approval, {
        presence,
        onStarted: noteAction,
      });

      return answered.kind === 'done';
    },
  );

  const actionID = asked.actionID;

  const result = await waitFor(async () => {
    const read = await you.act('kernel.result', { actionID });

    const ended = read.kind === 'done' ? read.value.result : null;

    invariant(ended?.kind === 'done', () => `the payment is at ${JSON.stringify(read)}`);

    return ended;
  });

  expect({ untapped: untapped.kind, chargesBefore, result, charges: site.charges }).toMatchObject({
    untapped: 'denied',
    chargesBefore: 0,
    result: {
      value: {
        status: 'paid',
        page: { text: 'Thank you. You paid with [secret removed] 09/31 [secret removed].' },
      },
    },
    charges: [['4000 0000 0000 0002', '09/31', '123']],
  });
});
