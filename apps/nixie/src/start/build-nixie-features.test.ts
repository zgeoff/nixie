import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { VaultOptions } from '@heynixie/vault';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { startAccountNixie } from './test-utils/start-account-nixie.ts';
import { startNotifiedNixie } from './test-utils/start-notified-nixie.ts';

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
      maxHours: 24,
      latestAtMs: expect.any(Number),
    },
    sentence: expect.stringContaining('at most 24 hours'),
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

test('it publishes no widget that fetches from a machine at home or from this one, and asks nobody', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-screen-sources-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
      NIXIE_LOCAL_ORIGINS: 'https://shed.example.test',
    }).settings,
    'start',
  );

  invariant(picked.kind === 'picked', 'the settings are complete');

  const started = await startNixieHost(picked.settings, {
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
    networkSettings: picked.settings.network,
  });

  invariant(started.kind === 'started', 'the host did not start');

  const nixie = started.nixie;

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const conversation = nixie.host.capability(
    nixie.actors.assistant,
    ['screens.write-widget', 'screens.publish-widget'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const publish = async (url: string) => {
    const written = await conversation.act('screens.write-widget', {
      name: `Tides at ${url}`,
      manifest: { sources: [{ url }] },
      put: [{ path: 'index.html', text: '<p>Tides</p>' }],
    });

    invariant(written.kind === 'done', 'the widget is written');

    return conversation.act('screens.publish-widget', {
      widgetID: written.value.widgetID,
      revision: 1,
    });
  };

  const published = await Promise.all([
    publish('https://192.168.1.7/status'),
    publish('https://10.0.0.4/'),
    publish('https://[fd00::7]/'),
    publish('https://router/'),
    publish('https://shed.example.test/status'),
  ]);

  const cards = await nixie.you.act('kernel.questions', { state: 'open' });

  expect({ published, cards }).toMatchObject({
    published: [
      { kind: 'refused', refusal: { kind: 'private-site', site: 'https://192.168.1.7' } },
      { kind: 'refused', refusal: { kind: 'private-site', site: 'https://10.0.0.4' } },
      { kind: 'refused', refusal: { kind: 'private-site', site: 'https://[fd00::7]' } },
      { kind: 'refused', refusal: { kind: 'private-site', site: 'https://router' } },
      { kind: 'refused', refusal: { kind: 'private-site', site: 'https://shed.example.test' } },
    ],
    cards: { kind: 'done', value: [] },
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
      actorID: 'assistant',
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

test('it tells a browser of a waiting card, unasked, once no page was on screen for 2 minutes', async () => {
  const notified = await startNotifiedNixie();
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
        text: 'nixie has 1 thing for you.',
        link: 'https://nixie.example/approvals',
        isLoud: true,
      },
    ],
    true,
  ]);
});

test('it tells a browser that the assistant asks you to take over the computer', async () => {
  const notified = await startNotifiedNixie();
  const phone = await notified.addBrowser('Potting shed phone');

  await notified.askToTakeOver();
  await notified.passUntil(() => phone.listReceived().length > 0);

  expect(phone.listReceived()).toStrictEqual([
    {
      text: 'nixie has 1 thing for you.',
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
      text: 'nixie has 1 thing for you.',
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
