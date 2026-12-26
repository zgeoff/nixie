import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { startStandInGoogle } from '@heynixie/google/test-utils';
import type { InputOf } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startTestCall } from '../start/test-utils/start-test-call.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

type TappedOperation = 'calls.connect' | 'google.set-client' | 'google.connect' | 'google.turn-on';

// The standard distribution on a web address, with a browser that you signed in and gave a passkey. Its
// requests to Google and to the speech service reach stand-ins on this machine, and any other request
// fails.
async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-google-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const google = startStandInGoogle();

  stack.defer(() => google.stop());

  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  stack.defer(() => speech.stop());

  // The token site, Gmail, and Calendar with Drive.
  const origins = new Set([
    'https://oauth2.googleapis.com',
    'https://gmail.googleapis.com',
    'https://www.googleapis.com',
  ]);

  const network: Network = {
    ...google.network,
    fetch: (pass, url, init) =>
      origins.has(new URL(url).origin)
        ? google.network.fetch(pass, url, init)
        : Promise.reject(new Error(`a request went to ${url}`)),
  };

  const scripted = buildScriptedProvider([]);
  const clock = buildJourneyClock(Date.parse('2027-03-01T09:00:00Z'));

  google.gmail.settings.nowMs = () => clock.now();

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC', ownerName: 'Wren' },
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      origin: 'https://nixie.example',
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
    },
    network: buildStandInNetwork(network, { 'https://api.grok.com': speech.url }),
  });

  invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const device = await signInDevice(nixie, 'Potting shed laptop');

  const sessionID = device.sessionID;
  const browser = nixie.youOn(sessionID);

  const authenticator = await createTestAuthenticator();

  const begun = await nixie.devices.passkeys.begin({
    sessionID,
    by: { kind: 'sign-in-code' },
    endsOthers: false,
  });

  invariant(begun.kind === 'begun', `no passkey was begun: ${begun.kind}`);

  const added = await nixie.devices.passkeys.finish({
    sessionID,
    clientActionID: 'passkey-1',
    response: await authenticator.register(begun.options),
    label: null,
  });

  invariant(added.kind === 'added', `no passkey was added: ${added.kind}`);

  // Does it as you do on the page, with a tap of your passkey.
  const actWithTap = async <Name extends TappedOperation>(
    operation: Name,
    input: InputOf<NixieOperations[Name]>,
  ) => {
    const purpose = { kind: 'act', operation, inputDigest: operation } as const;

    const asked = await nixie.devices.taps.ask({ sessionID, purpose });

    invariant(asked.kind === 'asked', `no tap was asked for: ${asked.kind}`);

    const tapped = await nixie.devices.taps.verify({
      sessionID,
      purpose,
      evidence: await authenticator.assert(asked.options),
    });

    invariant(tapped.kind === 'tapped', `the tap was refused: ${tapped.kind}`);

    return browser.act(operation, input, { presence: tapped.presence });
  };

  const listAccounts = async () => {
    const listed = await browser.act('google.list-accounts', {});

    invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

    return listed.value;
  };

  const setClient = {
    clientID: 'plots-1.apps.googleusercontent.com',
    clientSecret: 'client-secret-marrow',
  };

  return {
    google,
    browser,
    client: setClient,
    isTask: (request: ModelRequest) => request.system.includes('Look at the beds'),

    // How an action ends that waits for your passkey.
    untapped: { kind: 'denied', canRetry: true, reason: { detail: { level: 'recent' } } },
    actWithTap,
    listAccounts,
    requests: scripted.requests,
    script: scripted.push,
    advance: (durationMs: number) => {
      clock.advance(durationMs);
    },

    // Sets the client, signs in on Google's page and returns the account's ID.
    connect: async () => {
      await actWithTap('google.set-client', setClient);

      const asked = await actWithTap('google.connect', {});

      invariant(asked.kind === 'done', `the sign-in began ${JSON.stringify(asked)}`);

      const back = await google.agree(asked.value.authorizeURL, {
        subject: 'google-wren',
        address: 'wren@example.org',
      });

      const finished = await nixie.finishSignIn({
        sessionID,
        state: back.get('state') ?? '',
        code: back.get('code'),
        error: back.get('error'),
        issuer: back.get('iss'),
      });

      const listed = await listAccounts();

      const [account] = listed.accounts;

      invariant(account !== undefined, 'an account is connected');

      return { finished, accountID: account.accountID };
    },

    // The operations of Google that nixie shows your browser now.
    listOffered: async () => {
      const listed = await nixie.listOffered({ kind: 'session', sessionID, sessionKind: 'app' });

      return listed.map((one) => one.operation).filter((name) => name.startsWith('google.'));
    },
    speech,

    // Gives nixie the key of the speech service, and starts a call from your browser.
    startCall: async () => {
      await actWithTap('calls.connect', { key: 'plum-plum-plum-plum' });

      return startTestCall(nixie, sessionID);
    },
    markKnown: (place: string) => nixie.you.act('places.mark', { place }),

    // How the rules decide a mail of the assistant's to this address.
    readMailRuling: async (address: string) => {
      const tested = await nixie.you.act('rules.test', {
        draft: { body: { name: 'nothing', ruling: 'deny', effects: ['nothing.matches'] } },
        action: {
          operation: 'google.mail-send',
          actorID: nixie.actors.assistant.id,
          input: {},
          cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
          impact: {
            changesData: true,
            undoable: false,
            widensAccess: false,
            destinations: [{ kind: 'address', id: address }],
            contacts: ['https://gmail.googleapis.com'],
          },
        },
      });

      invariant(tested.kind === 'done', `the test ended ${JSON.stringify(tested)}`);

      return tested.value.current.kind;
    },
    readHealth: async () => {
      const read = await nixie.you.act('health.read', {});

      invariant(read.kind === 'done', `the health read ended ${read.kind}`);

      return JSON.stringify(read.value);
    },
    post: (text: string) => nixie.you.act('conversation.post', { text }),
    createTask: async (name: string) => {
      const created = await nixie.you.act('tasks.create', {
        name,
        brief: 'Say how the beds look.',
        actions: ['time_now'],
        ongoing: true,
      });

      invariant(created.kind === 'done', `the create ended ${created.kind}`);

      return created.value.taskID;
    },
    createOneOff: async (name: string, actions?: readonly string[]) => {
      const created = await nixie.you.act('tasks.create', {
        name,
        brief: 'Ask by mail when the seeds come, and say what the answer is.',
        ...(actions === undefined ? {} : { actions: [...actions] }),
      });

      invariant(created.kind === 'done', `the create ended ${JSON.stringify(created)}`);

      return created.value.taskID;
    },
    readTask: async (taskID: InputOf<NixieOperations['tasks.read']>['taskID']) => {
      const read = await nixie.you.act('tasks.read', { taskID });

      invariant(read.kind === 'done', `the read ended ${JSON.stringify(read)}`);

      return read.value;
    },
    messageTask: (taskID: InputOf<NixieOperations['tasks.post']>['to']) =>
      nixie.you.act('tasks.post', { to: taskID, text: 'Look once more.' }),
  };
}

test('it connects an account that you sign in to on the page of Google, and comes back to its page', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();
  const listed = await ctx.listAccounts();

  expect({ finished: connected.finished, accounts: listed.accounts }).toMatchObject({
    finished: { kind: 'finished', to: '/google' },
    accounts: [{ address: 'wren@example.org', isOn: true, state: 'working' }],
  });
});

test('it waits for your passkey before it sets a client, and before it connects an account', async () => {
  const ctx = await setupTest();
  const untapped = await ctx.browser.act('google.set-client', ctx.client);
  const tapped = await ctx.actWithTap('google.set-client', ctx.client);

  // A tap covers 10 minutes.
  ctx.advance(60 * 60_000);

  const connecting = await ctx.browser.act('google.connect', {});

  expect([untapped, tapped, connecting]).toMatchObject([
    ctx.untapped,
    { kind: 'done' },
    ctx.untapped,
  ]);
});

test('it turns an account off with no tap, and on again only with one', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();

  const accountID = connected.accountID;

  const off = await ctx.browser.act('google.turn-off', { accountID });

  // The tap of the connect covers 10 minutes.
  ctx.advance(60 * 60_000);

  const untapped = await ctx.browser.act('google.turn-on', { accountID });
  const tapped = await ctx.actWithTap('google.turn-on', { accountID });

  expect([off, untapped, tapped]).toMatchObject([{ kind: 'done' }, ctx.untapped, { kind: 'done' }]);
});

test('it holds a new task to the accounts that are on', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const made = await ctx.browser.act('tasks.create', {
    name: 'Seed post',
    brief: 'Look for seed catalogues.',
    actions: ['google.mail-search'],
  });

  invariant(made.kind === 'done', `the task ended ${made.kind}`);

  const read = await ctx.browser.act('tasks.read', { taskID: made.value.taskID });

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect(read.value.accounts).toStrictEqual(['wren@example.org']);
});

test('it shows your browser the setup and the accounts while no client is set', async () => {
  const ctx = await setupTest();
  const offered = await ctx.listOffered();

  expect(offered).toIncludeSameMembers([
    'google.read-setup',
    'google.set-client',
    'google.remove-client',
    'google.connect',
    'google.turn-off',
    'google.turn-on',
    'google.forget-account',
    'google.list-accounts',
  ]);
});

test('it lets a mail go at once to your own address and to people you know, and asks for any other', async () => {
  const ctx = await setupTest();
  const before = await ctx.readMailRuling('wren@example.org');

  await ctx.connect();
  await ctx.markKnown('finch@allotment.example');

  const own = await ctx.readMailRuling('wren@example.org');
  const known = await ctx.readMailRuling('finch@allotment.example');
  const other = await ctx.readMailRuling('robin@library.example');

  expect({ before, own, known, other }).toStrictEqual({
    before: 'ask',
    own: 'allow',
    known: 'allow',
    other: 'ask',
  });
});

test('it gives a call the tools that read a calendar, and no other tool of Google', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.startCall();

  const offered = ctx.speech.sessions[0]?.tools ?? [];

  expect(offered.filter((name) => /^(?:calendar|gmail|drive|google)_/u.test(name))).toStrictEqual([
    'calendar_list_calendars',
    'calendar_list_events',
    'calendar_read_event',
  ]);
});

test('it reads an event on a call with its words fenced, because somebody else may have written them', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.google.calendar.seed('wren@example.org', {
    id: 'pears',
    summary: 'Prune the pears',
    organizer: 'robin@library.example',
    start: '2027-03-02T09:00:00Z',
    end: '2027-03-02T10:00:00Z',
  });

  ctx.speech.script(
    {
      use: [
        {
          name: 'calendar_list_events',
          input: { from: '2027-03-02T00:00:00Z', to: '2027-03-03T00:00:00Z' },
        },
      ],
    },
    { say: 'You prune the pears at nine.' },
  );

  await ctx.startCall();

  ctx.speech.hear('What is on tomorrow?');

  await waitFor(() => {
    expect(ctx.speech.sessions[0]?.results).toHaveLength(1);
  });

  expect(ctx.speech.sessions[0]?.results[0]).toMatch(
    /<tool-result source="untrusted" field="events\.0\.title" fence="[\w-]+">\nPrune the pears\n/u,
  );
});

test('it names Google in the health of nixie', async () => {
  const ctx = await setupTest();
  const health = await ctx.readHealth();

  expect(health).toInclude('"google"');
});

test('it wakes the conversation on a mail that it waits for', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: {
              on: 'google.mail-arrived',
              match: { accountID: connected.accountID, from: ['seeds@orchard.example'] },
            },
          },
        },
      ],
    },
    { text: 'I will watch for it.' },
    { text: 'The seeds are on their way.' },
  );

  await ctx.post('Tell me when the seed shop writes.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  // The first look takes its place in the mailbox, and a later one finds what came since.
  await waitFor(() => {
    expect(ctx.google.requests.some((request) => request.address.endsWith('/profile'))).toBeTrue();
  });

  await ctx.google.waitForAnswers();

  ctx.google.gmail
    .open('wren@example.org')
    .deliver({ from: 'seeds@orchard.example', subject: 'Your marrows' });

  ctx.advance(3 * 60_000);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const woken = JSON.stringify(ctx.requests[2]?.messages);

  expect(woken).toInclude('Your marrows');
});

test('it keeps a mail trigger while the account is off and tells the conversation when it is forgotten', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();

  const accountID = connected.accountID;

  const created = await ctx.browser.act('tasks.create', {
    name: 'Seed check',
    brief: 'Count seeds.',
    ongoing: true,
    report: 'none',
    when: { on: 'google.mail-arrived', match: { accountID, from: ['seeds@orchard.example'] } },
  });

  invariant(created.kind === 'done', 'the mail starts a task');

  const taskID = created.value.taskID;

  const before = await ctx.readTask(taskID);
  const off = await ctx.browser.act('google.turn-off', { accountID });

  ctx.advance(84 * 60_000);

  const paused = await ctx.readTask(taskID);

  expect(off.kind).toBe('done');
  expect(before.triggerID).not.toBeNull();
  expect(paused).toMatchObject({ triggerID: before.triggerID, problem: null });
  expect(ctx.requests).toHaveLength(0);

  ctx.script({ text: 'I will ask about a new trigger.' });

  const forgotten = await ctx.browser.act('google.forget-account', { accountID });

  expect(forgotten.kind).toBe('done');

  ctx.advance(60_000);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const after = await ctx.readTask(taskID);

  const heard = JSON.stringify(ctx.requests[0]?.messages);

  expect(after.triggerID).toBeNull();
  expect(after.when).toBeNull();
  expect(after.problem).toInclude('This trigger can no longer start the task');
  expect(heard).toInclude('Seed check');
  expect(heard).toInclude('This trigger can no longer start the task');
  expect(heard).not.toInclude('orchard.example');
  expect(heard).not.toInclude(accountID);
  expect(heard).not.toInclude('wren@example.org');
  expect(heard.match(/This trigger can no longer start the task/gu)).toHaveLength(1);

  ctx.advance(84 * 60_000);
  ctx.script({ text: 'Dry.' });

  await ctx.post('How is the soil?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const later = JSON.stringify(ctx.requests[1]?.messages);

  expect(later).toInclude('How is the soil?');
  expect(later.match(/This trigger can no longer start the task/gu)).toHaveLength(1);
});

test.each(['task', 'account'])(
  'it gives no warning about a forgotten task when the %s goes first',
  async (first) => {
    const ctx = await setupTest();
    const connected = await ctx.connect();

    const accountID = connected.accountID;

    const created = await ctx.browser.act('tasks.create', {
      name: 'Seed check',
      brief: 'Count seeds.',
      when: { on: 'google.mail-arrived', match: { accountID } },
    });

    invariant(created.kind === 'done', 'the mail starts a task');

    const taskID = created.value.taskID;

    // Hold the conversation so a warning queued just before the task goes cannot be read yet.
    const only = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

    await ctx.browser.act('kernel.pause', { only });

    const forgetTask = () => ctx.browser.act('tasks.forget', { taskID });
    const forgetAccount = () => ctx.browser.act('google.forget-account', { accountID });
    const before = first === 'task' ? await forgetTask() : await forgetAccount();
    const after = first === 'task' ? await forgetAccount() : await forgetTask();

    ctx.advance(84 * 60_000);
    ctx.script({ text: 'Dry.' });

    await ctx.browser.act('kernel.resume', { only });
    await ctx.post('How is the soil?');

    await waitFor(() => {
      expect(ctx.requests).toHaveLength(1);
    });

    const heard = JSON.stringify(ctx.requests[0]?.messages);

    expect(before.kind).toBe('done');
    expect(after.kind).toBe('done');
    expect(heard).toInclude('How is the soil?');
    expect(heard).not.toInclude('Seed check');
    expect(heard).not.toInclude('This trigger can no longer start the task');
  },
);

test('it shows the model no word of a mail once you forgot its account', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect();

  ctx.script(
    {
      toolUses: [
        {
          name: 'triggers_set',
          input: {
            when: {
              on: 'google.mail-arrived',
              match: { accountID: connected.accountID, from: ['seeds@orchard.example'] },
            },
          },
        },
      ],
    },
    { text: 'I will watch for it.' },
    { text: 'They wrote.' },
    { text: 'It is dry.' },
  );

  await ctx.post('Tell me when the seed shop writes.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
    expect(ctx.google.requests.some((request) => request.address.endsWith('/profile'))).toBeTrue();
  });

  await ctx.google.waitForAnswers();

  ctx.google.gmail
    .open('wren@example.org')
    .deliver({ from: 'seeds@orchard.example', subject: 'Your marrows' });

  ctx.advance(3 * 60_000);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const forgotten = await ctx.browser.act('google.forget-account', {
    accountID: connected.accountID,
  });

  await ctx.post('How is the soil?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const woken = JSON.stringify(ctx.requests[2]?.messages);
  const after = JSON.stringify(ctx.requests[3]);

  expect(forgotten.kind).toBe('done');
  expect(woken).toInclude('Your marrows');
  expect(after).not.toInclude('Your marrows');
  expect(after).not.toInclude('orchard.example');
});

test('it tells the conversation of an account whose sign-in ended, and each run of a task once', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'time_now', input: {} }], when: ctx.isTask },
    { text: 'The beds look dry.', when: ctx.isTask },
    { text: 'They still do.', when: ctx.isTask },
    {
      text: 'Noted.',
      gate: Promise.withResolvers<void>().promise,
      when: (request: ModelRequest) => !ctx.isTask(request),
    },
  );

  await ctx.connect();

  ctx.google.endGrants('wren@example.org');
  ctx.advance(25 * 60 * 60_000);

  await waitFor(async () => {
    const listed = await ctx.listAccounts();

    expect(listed.accounts).toMatchObject([{ state: 'ended' }]);
  });

  await ctx.post('Good morning.');

  const taskID = await ctx.createTask('Look at the beds');

  await ctx.messageTask(taskID);

  const readTaskRequests = () => ctx.requests.filter((request) => ctx.isTask(request));

  await waitFor(() => {
    expect(readTaskRequests()).toHaveLength(2);
  });

  await ctx.messageTask(taskID);

  await waitFor(() => {
    expect(readTaskRequests()).toHaveLength(3);
  });

  const line = "The Google account wren@example.org doesn't work.";

  const countLines = (request: ModelRequest | undefined) =>
    JSON.stringify(request?.messages).split(line).length - 1;

  expect({
    conversation: countLines(ctx.requests.find((request) => !ctx.isTask(request))),
    task: readTaskRequests().map((request) => countLines(request)),
  }).toStrictEqual({ conversation: 1, task: [1, 1, 2] });
});

test.each([
  ['with every tool', undefined],
  ['given only the tool that sends', ['gmail_send']],
  ['given the tool that sends and the trigger', ['gmail_send', 'google.mail-arrived']],
])('it ends a one-off task once it read the answer to its mail, %s', async (_case, actions) => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.script(
    {
      toolUses: [
        {
          name: 'gmail_send',
          input: { to: ['wren@example.org'], subject: 'Seeds', text: 'When do they come?' },
        },
      ],
      when: ctx.isTask,
    },
    { text: 'I asked, and wait for the answer.', when: ctx.isTask },
    { text: 'They come on Tuesday.', when: ctx.isTask },
    { text: 'Noted.', when: (request: ModelRequest) => !ctx.isTask(request) },
  );

  const taskID = await ctx.createOneOff('Look at the beds', actions);

  const mailbox = ctx.google.gmail.open('wren@example.org');
  const readTaskRequests = () => ctx.requests.filter((request) => ctx.isTask(request));

  // The first look takes its place in the mailbox, and a later one finds what came since.
  await waitFor(() => {
    expect(readTaskRequests()).toHaveLength(2);
    expect(mailbox.listSent()).toHaveLength(1);
    expect(ctx.google.requests.some((request) => request.address.endsWith('/profile'))).toBeTrue();
  });

  await ctx.google.waitForAnswers();

  const waiting = await ctx.readTask(taskID);

  mailbox.deliver({
    from: 'seeds@orchard.example',
    subject: 'Re: Seeds',
    threadID: mailbox.listSent()[0]?.threadID ?? '',
  });

  ctx.advance(3 * 60_000);

  await waitFor(() => {
    expect(readTaskRequests()).toHaveLength(3);
  });

  await waitFor(async () => {
    const task = await ctx.readTask(taskID);

    expect(task).toMatchObject({ state: 'done', report: 'They come on Tuesday.', waitsFor: [] });
  });

  const woken = JSON.stringify(readTaskRequests()[2]?.messages);

  expect(waiting).toMatchObject({ state: 'waiting', waitsFor: [{ kind: 'trigger' }] });
  expect(woken).toInclude('When do they come?');
  expect(woken).toInclude('Re: Seeds');
});
