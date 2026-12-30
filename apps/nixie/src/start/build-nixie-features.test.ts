import { expect, expectTypeOf, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import type { TapPurpose } from '@heynixie/devices';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { field } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { VaultOptions } from '@heynixie/vault';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createCheckoutSite } from '../computer/test-utils/create-checkout-site.ts';
import { startComputerJourney } from '../computer/test-utils/start-computer-journey.ts';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { readAgentID } from '../test-utils/read-agent-id.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';
import { startAccountNixie } from './test-utils/start-account-nixie.ts';
import { startNotifiedNixie } from './test-utils/start-notified-nixie.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';
import { stopTestNixie } from './test-utils/stop-test-nixie.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-local-origins-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const startWithLocalOrigin = async (localOrigin: string) => {
    const picked = pickNixieSettings(
      readNixieSettings({
        NIXIE_DATA_PATH: store.dataPath,
        NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
        NIXIE_LOCAL_ORIGINS: localOrigin,
      }).settings,
      'start',
    );

    invariant(picked.kind === 'picked', 'the settings are complete');

    const started = await startTestNixie({
      config: picked.settings,
      deps: {
        clock: systemClock,
        ids: systemIDs,
        log: throwHookFailure,
        networkSettings: picked.settings.network,
      },
    });

    invariant(started.kind === 'started', 'the host did not start');

    const nixie = started.nixie;

    stack.defer(() => stopTestNixie(nixie));

    return nixie;
  };

  return { startWithLocalOrigin };
}

test('it takes the times a card returns from the settings of a start', async () => {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-rule-settings-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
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

  stack.defer(() => stopTestNixie(nixie));

  const times = await nixie.you.act('rules.read-later-times', {});

  expect(times).toMatchObject({
    kind: 'done',
    value: { afterMinutes: 90, eveningAt: '19:30', morningAt: '08:00' },
  });
});

test.each([
  [
    'a name that a feature has',
    { server: 'reminders' },
    { kind: 'refused', refusal: { kind: 'name-taken', server: 'reminders' } },
  ],
  [
    'a name that the kernel has',
    { server: 'kernel' },
    { kind: 'refused', refusal: { kind: 'name-taken', server: 'kernel' } },
  ],
  [
    'a name that the kernel keeps back',
    { server: 'sqlite' },
    { kind: 'refused', refusal: { kind: 'name-taken', server: 'sqlite' } },
  ],
  [
    'a query in the address',
    { url: 'https://orchard.example/mcp?key=pear' },
    {
      kind: 'invalid',
      issues: [
        {
          path: ['url'],
          message: 'write the address with no user name, password, query or fragment',
        },
      ],
    },
  ],
  [
    'an address that NIXIE_LOCAL_ORIGINS lets a model use',
    { url: 'https://model.example/mcp' },
    { kind: 'refused', refusal: { kind: 'own-machine', server: 'meadow' } },
  ],
  [
    'an HTTP address without a private network',
    { url: 'http://meadow.example/mcp' },
    {
      kind: 'invalid',
      issues: [
        {
          path: ['url'],
          message: 'write an https address, or give the private network that the server is in',
        },
      ],
    },
  ],
] as const)('it refuses %s when connecting a tool server', async (_name, wrong, refused) => {
  const ctx = await setupTest();
  const nixie = await ctx.startWithLocalOrigin('https://model.example');

  const connected = await nixie.you.actByName('mcp.connect', {
    server: 'meadow',
    url: 'https://meadow.example/mcp',
    signIn: { clientID: 'nixie-meadow', scopes: [] },
    ...wrong,
  });

  expect(connected).toMatchObject(refused);
});

test('it asks before publishing a widget that reads a home-network address over HTTP', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startWithLocalOrigin('https://shed.example.test');

  const conversation = nixie.host.capability(
    nixie.actors.assistant,
    ['screens.write-widget', 'screens.publish-widget'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const written = await conversation.act('screens.write-widget', {
    name: 'Greenhouse temperature',
    manifest: { sources: [{ url: 'http://greenhouse.example/status', within: '192.168.1.0/24' }] },
    put: [{ path: 'index.html', text: '<p>Temperature</p>' }],
  });

  invariant(written.kind === 'done', 'the widget is written');

  const published = await conversation.act('screens.publish-widget', {
    widgetID: written.value.widgetID,
    revision: 1,
  });

  const cards = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(cards.kind === 'done', `the questions read ended ${cards.kind}`);

  expect({
    published: published.kind,
    cards: cards.value.map((card) => card.operation),
  }).toStrictEqual({
    published: 'asked',
    cards: ['screens.publish-widget'],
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

test.each([
  ['a sign-in', 'vault.sign-in', '/sign-in', 'E3'],
  ['a password change', 'vault.change-password', '/change', 'E4'],
] as const)(
  'it offers a rule for %s that holds only for that account, its group and that site',
  async (_name, operation, path, submit) => {
    const accounts = await startAccountNixie();
    const groupID = await accounts.addGroup('shops');
    const entryID = await accounts.addAccount('marlow');
    const otherID = await accounts.addAccount('moss');

    await accounts.retireRule('allow-account-sign-in');

    const url = `https://library.example${path}`;

    const first = await accounts.act(operation, url, { entryID, submit });

    await accounts.alwaysAllow();

    const again = await accounts.act(operation, url, { entryID, submit });
    const otherAccount = await accounts.act(operation, url, { entryID: otherID, submit });

    const otherSite = await accounts.act(operation, `https://login.library.example${path}`, {
      entryID,
      submit,
    });

    await accounts.you.act('vault.edit', { entryID, groupID });

    const otherGroup = await accounts.act(operation, url, { entryID, submit });

    expect(
      [first, again, otherAccount, otherSite, otherGroup].map((result) => result.kind),
    ).toStrictEqual(['asked', 'done', 'asked', 'asked', 'asked']);
  },
);

test('it lists both saved rules with the group each account belongs to', async () => {
  const accounts = await startAccountNixie();
  const shops = await accounts.addGroup('shops');
  const clubs = await accounts.addGroup('clubs');
  const first = await accounts.addAccount('marlow');
  const second = await accounts.addAccount('moss');

  await accounts.you.act('vault.edit', { entryID: first, groupID: shops });
  await accounts.you.act('vault.edit', { entryID: second, groupID: clubs });
  await accounts.retireRule('allow-account-sign-in');

  const page = 'https://library.example/sign-in';

  await accounts.act('vault.sign-in', page, { entryID: first, submit: 'E3' });
  await accounts.alwaysAllow();
  await accounts.act('vault.sign-in', page, { entryID: second, submit: 'E3' });
  await accounts.alwaysAllow();

  const rules = await accounts.readRules();

  expect(rules.map((rule) => rule.words?.words)).toStrictEqual(
    expect.arrayContaining([
      expect.stringContaining('every `vault.group` it uses is `shops`'),
      expect.stringContaining('every `vault.group` it uses is `clubs`'),
    ]),
  );
});

test('it names the group of accounts in the words of a rule, on the card, in the list and in a test', async () => {
  const accounts = await startAccountNixie();
  const groupID = await accounts.addGroup('shops');
  const entryID = await accounts.addAccount('marlow');

  await accounts.you.act('vault.edit', { entryID, groupID });
  await accounts.retireRule('allow-account-sign-in');
  await accounts.act('vault.sign-in', 'https://library.example/sign-in', { entryID, submit: 'E3' });

  const offered = await accounts.alwaysAllow();
  const rules = await accounts.readRules();

  const written = rules.find((rule) => rule.words?.words.includes('vault.group') === true);

  invariant(written?.body, 'the rule for the group is listed');

  const tested = await accounts.you.act('rules.test', {
    draft: { body: written.body },
    action: {
      operation: 'vault.sign-in',
      askedBy: await readAgentID(accounts),
      input: {},
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  const offersLongID = offered.includes(entryID);

  expect({ offered, offersLongID, listed: written.words, tested }).toMatchObject({
    offered: expect.stringContaining('every `vault.group` it uses is `shops`'),
    offersLongID: false,
    listed: { words: expect.stringContaining('every `vault.group` it uses is `shops`') },
    tested: {
      kind: 'done',
      value: {
        draft: {
          words: { words: expect.stringContaining('every `vault.group` it uses is `shops`') },
        },
      },
    },
  });
});

test('it pays with a locked card once one tap approves the payment, and not before', async () => {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-locked-card-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const journey = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock: systemClock,
    webDir: null,
    replies: [],
  });

  stack.defer(() => stopTestNixie(journey.nixie, journey.stop));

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

test('it asks before a payment with no exchange rate, with the starter rules as they ship', async () => {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-no-rate-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // no site of exchange rates answers this nixie
  const journey = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock: systemClock,
    webDir: null,
    replies: [],
  });

  stack.defer(() => stopTestNixie(journey.nixie, journey.stop));

  const nixie = journey.nixie;
  const site = createCheckoutSite(journey.desktop);

  const session = await signInDevice(nixie, 'Greenhouse tablet');

  const you = nixie.youOn(session.sessionID);

  const added = await you.act('vault.add', {
    kind: 'card',
    label: 'Garden card',
    number: '4000 0000 0000 0002',
    expiry: '09/31',
    code: '123',
  });

  invariant(added.kind === 'done', `the card ended ${added.kind}`);

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['computer.browser-open', 'wallet.pay'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const opened = await assistant.act('computer.browser-open', { url: site.address });

  invariant(opened.kind === 'done', `the page ended ${opened.kind}`);

  const paid = await assistant.act('wallet.pay', {
    viewID: opened.value.viewID,
    submit: 'E7',
    amount: { value: '12.50', currency: 'EUR' },
    item: 'two trays of seedlings',
  });

  const listed = await you.act('kernel.questions', { state: 'open' });

  expect({ paid, listed, charges: site.charges }).toMatchObject({
    paid: { kind: 'asked' },
    listed: { value: [{ description: { kind: 'drawn' } }] },
    charges: [],
  });
});

test('it tells a browser of a waiting card, unasked, once no page was on screen for 2 minutes', async () => {
  // The two-minute hold crosses midnight, when a proposal without an explicit end would expire.
  const notified = await startNotifiedNixie(Date.UTC(2031, 2, 3, 23, 59, 1));
  const phone = await notified.addBrowser('Potting shed phone');

  const shownAtMs = notified.clock.now();

  notified.page.shownAtMs = shownAtMs;

  await notified.raiseCard();

  notified.clock.advance(90_000);

  await notified.passUntil(() => phone.listReceived().length > 0);

  const waitedMs = (notified.posted[0]?.atMs ?? 0) - shownAtMs;

  expect([phone.listReceived(), waitedMs >= 120_000]).toStrictEqual([
    [
      {
        text: 'Allow notebook.write.',
        link: 'https://nixie.example/approvals',
        isLoud: true,
      },
    ],
    true,
  ]);
});

test("it links a due reminder's notice to the thread that the reminder came to", async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  const opened = await notified.nixie.you.act('conversation.create-thread', {
    message: 'Plan the orchard.',
  });

  invariant(opened.kind === 'done', () => `the thread ended ${JSON.stringify(opened)}`);

  const threadID = opened.value.threadID;
  const dueAtMs = notified.clock.now() + 60_000;

  await notified.nixie.you.act('reminders.set', {
    name: 'Prune the pear',
    note: 'Take the long ladder.',
    when: { at: dueAtMs },
    threadID,
  });

  await notified.nixie.you.act('reminders.set', {
    name: 'Water the fern',
    note: 'Half a can.',
    when: { at: dueAtMs + 600_000 },
    threadID: CONVERSATION_THREAD_ID,
  });

  await notified.passUntil(() => phone.listReceived().length > 0);

  notified.clock.advance(600_000);

  await notified.passUntil(() => phone.listReceived().length > 1);

  expect(phone.listReceived()).toMatchObject([
    { text: 'Prune the pear', link: `https://nixie.example/threads/${threadID}` },
    { text: 'Water the fern', link: 'https://nixie.example/' },
  ]);
});

test('it links a notice to the thread whose agent sent it', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  const opened = await notified.nixie.you.act('conversation.create-thread', {
    message: 'Plan the orchard.',
  });

  invariant(opened.kind === 'done', () => `the thread ended ${JSON.stringify(opened)}`);

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const read = await notified.nixie.you.act('conversation.read-thread', { threadID });

  invariant(read.kind === 'done', () => `the read ended ${JSON.stringify(read)}`);

  const inboxID = read.value.thread.participants[0]?.inboxID;

  invariant(inboxID !== undefined, 'an agent takes part');

  const sendFrom = (id: string, text: string) =>
    notified.nixie.host
      .capability(notified.nixie.actors.assistant, ['notifications.send'], {
        cause: [{ type: 'threads.thread', id }],
      })
      .act('notifications.send', { text });

  await sendFrom(inboxID, 'The pears are ripe.');

  await notified.passUntil(() => phone.listReceived().length > 0);

  await sendFrom(CONVERSATION_THREAD_ID, 'The fern has water.');

  await notified.passUntil(() => phone.listReceived().length > 1);

  expect(phone.listReceived()).toMatchObject([
    { text: 'The pears are ripe.', link: `https://nixie.example/threads/${threadID}` },
    { text: 'The fern has water.', link: 'https://nixie.example/' },
  ]);
});

test('it tells a browser that the assistant asks you to take over the computer', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  await notified.askToTakeOver();
  await notified.passUntil(() => phone.listReceived().length > 0);

  expect(phone.listReceived()).toStrictEqual([
    {
      text: 'The shop asks a word',
      link: 'https://nixie.example/approvals',
      isLoud: true,
    },
  ]);
});

test('it tells a browser, with no sound, of a sign-up that stayed unfinished for 7 days', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  await notified.leaveSignUp();

  notified.clock.advance(7 * 24 * 60 * 60 * 1000);

  await notified.passUntil(() => phone.listReceived().length > 0);

  expect(phone.listReceived()).toStrictEqual([
    {
      text: "Your sign-up at library.example isn't finished.",
      link: 'https://nixie.example/approvals',
      isLoud: false,
    },
  ]);
});

test('it tells a browser again, silently, once the ask to take over is withdrawn', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  await notified.askToTakeOver();
  await notified.passUntil(() => phone.listReceived().length > 0);
  await notified.withdrawAsk();
  await notified.passUntil(() => phone.listReceived().length > 1);

  expect(phone.listReceived().slice(1)).toStrictEqual([
    { text: 'Nothing waits for you now.', link: 'https://nixie.example/approvals', isLoud: false },
  ]);
});

test('it sends nothing to a browser that signed out', async () => {
  const notified = await startNotifiedNixie();
  const laptop = await notified.addBrowser('Seed ledger laptop');
  const phone = await notified.addBrowser('Potting shed phone');
  const signedOut = await laptop.you.act('devices.sign-out', {});

  await notified.raiseCard();
  await notified.passUntil(() => phone.listReceived().length > 0);

  expect([signedOut.kind, laptop.listReceived()]).toStrictEqual(['done', []]);
});

test('it asks the rules before the network it was given sees a push', async () => {
  const notified = await startNotifiedNixie();

  await notified.addBrowser('Potting shed phone');

  const written = await notified.nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no pushes', ruling: 'deny', effects: ['notifications.push'] },
  });

  await notified.raiseCard();

  await waitFor(
    async () => {
      notified.clock.advance(5000);

      const activity = await notified.nixie.you.act('kernel.activity', { newestFirst: true });

      expect(activity).toMatchObject({
        kind: 'done',
        value: {
          records: expect.arrayContaining([
            expect.objectContaining({ operation: 'notifications.push', result: 'denied' }),
          ]),
        },
      });
    },
    { intervalMs: 100 },
  );

  expect([written.kind, notified.posted]).toStrictEqual(['done', []]);
});
