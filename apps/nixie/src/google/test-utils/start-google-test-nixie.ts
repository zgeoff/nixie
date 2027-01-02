import { expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { createFolderStorage } from '@heynixie/files';
import { startStandInGoogle } from '@heynixie/google/test-utils';
import { checkNetworkPass, field } from '@heynixie/kernel';
import type { InputOf } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { openNodeFolder } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { NixieOperations } from '../../start/build-nixie-features.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { startTestCall } from '../../start/test-utils/start-test-call.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { openTestThread } from '../../test-utils/open-test-thread.ts';
import { postTestMessage } from '../../test-utils/post-test-message.ts';
import { readAgentID } from '../../test-utils/read-agent-id.ts';
import { buildStandInNetwork } from '../../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

type TappedOperation =
  | 'agents.create'
  | 'agents.clone'
  | 'agents.edit'
  | 'models.connect'
  | 'calls.allow'
  | 'conversation.add-agent'
  | 'conversation.remove-agent'
  | 'google.set-client'
  | 'google.connect'
  | 'google.turn-on'
  | 'rules.change';

type ThreadID = InputOf<NixieOperations['conversation.read-thread']>['threadID'];

// The standard distribution on a web address, with a browser that you signed in and gave a passkey. Its
// requests to Google and to the speech service reach stand-ins on this machine, and any other request
// fails.
export async function startGoogleTestNixie(keepRequestCopies = false) {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-google-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const google = startStandInGoogle();

  stack.defer(() => google.stop());

  const speechServers = stack.use(new AsyncDisposableStack());
  const standIns: Record<string, string> = {};

  // The token site, Gmail, and Calendar with Drive.
  const origins = new Set([
    'https://oauth2.googleapis.com',
    'https://gmail.googleapis.com',
    'https://www.googleapis.com',
  ]);

  const scriptedModelOrigin = 'https://models.orchard.test';

  const answerRequest: Network['fetch'] = (pass, url, init) => {
    const origin = new URL(url).origin;

    if (keepRequestCopies && origin === scriptedModelOrigin) {
      checkNetworkPass(pass, url).noteHeard();

      return Promise.resolve(new Response(null, { status: 204 }));
    }

    return origins.has(origin)
      ? google.network.fetch(pass, url, init)
      : Promise.reject(new Error(`a request went to ${url}`));
  };

  const network: Network = { ...google.network, fetch: answerRequest };
  const scripted = buildScriptedProvider([]);
  const clock = buildJourneyClock(Date.parse('2027-03-01T09:00:00Z'));
  const copiesFolder = join(folder, 'request-copies');

  google.gmail.settings.nowMs = () => clock.now();

  const start = () =>
    startTestNixie({
      config: { ...installed, homeZone: 'UTC', ownerName: 'Wren' },
      deps: {
        clock,
        ids: systemIDs,
        log: throwHookFailure,
        origin: 'https://nixie.example',
        model: {
          ...buildScriptedModels(),
          harness: (profile, send) => ({
            async *stream(request, signal) {
              if (keepRequestCopies) {
                const sent = await send(profile.baseURL, {
                  method: 'POST',
                  body: JSON.stringify(request),
                  signal,
                });

                invariant(sent.ok, 'the stand-in accepted the scripted model input');
              }

              yield* scripted.provider.stream(request, signal);
            },
          }),
        },
        ...(keepRequestCopies
          ? {
              requestCopies: {
                storage: createFolderStorage(openNodeFolder(copiesFolder)),
                startsOn: true,
                days: 30,
                bytes: 20_000_000,
              },
            }
          : {}),
      },
      network: buildStandInNetwork(network, standIns),
    });

  const started = await start();

  invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

  let nixie = started.nixie;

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

  const readOrdinaryThread = async (threadID: ThreadID) => {
    const read = await nixie.you.act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return read.value;
  };

  const postToThread = async (threadID: ThreadID, message: string) => {
    const read = await readOrdinaryThread(threadID);

    const sent = await nixie.you.act('conversation.send', {
      threadID,
      membershipVersion: read.thread.membershipVersion,
      message,
    });

    invariant(sent.kind === 'done', () => JSON.stringify(sent));
  };

  // How many turns each inbox had when openThread returned, which a test reads past.
  const openingTurns = new Map<string, number>();

  const readOrdinaryTurns = async (inboxID: string) => {
    const read = await nixie.you.act('agent.turns', { threadID: inboxID, sinceMs: 0 });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    const after = read.value.slice(openingTurns.get(inboxID) ?? 0);

    return after.map((turn) => ({ outcome: turn.outcome, hasReply: turn.replyID !== null }));
  };

  const readSavedRequests = async (inboxID: string) => {
    const transcript = await nixie.you.act('agent.transcript', { threadID: inboxID });
    const copies = await nixie.you.act('models.read-copies', { threadID: inboxID });

    invariant(transcript.kind === 'done', () => JSON.stringify(transcript));
    invariant(copies.kind === 'done', () => JSON.stringify(copies));

    const ids = transcript.value
      .filter((item) => item.kind === 'request-started')
      .map((item) => {
        const requestID = item.detail['requestID'];

        invariant(typeof requestID === 'string');

        return requestID;
      });

    const opening = openingTurns.get(inboxID) ?? 0;

    expect(copies.value.map((copy) => copy.requestID).toSorted()).toStrictEqual(ids.toSorted());

    return Promise.all(
      ids.slice(opening).map(async (requestID) => {
        const opened = await nixie.you.act('models.read-copy', { requestID });

        invariant(opened.kind === 'done', () => JSON.stringify(opened));

        const copy = await nixie.downloads['request-copies']?.readOpened(requestID);

        invariant(copy?.kind === 'read');

        return new TextDecoder().decode(copy.bytes);
      }),
    );
  };

  return {
    // Opens a thread and waits for its answer, then forgets the request it made of the model. Call it
    // before the test queues a reply.
    openThread: async () => {
      scripted.push({ text: 'Morning.' });

      const thread = await openTestThread(nixie.you);

      const threadID = field.id('conversation.thread').parse(thread.threadID);

      await waitFor(async () => {
        const read = await readOrdinaryThread(threadID);

        invariant(read.messages.length === 2, 'the thread is answered');
      });

      scripted.requests.splice(0);
      openingTurns.set(thread.inboxID, 1);

      return { ...thread, threadID };
    },
    readOrdinaryThread,
    postToThread,
    readOrdinaryTurns,
    readSavedRequests,
    restart: async () => {
      await nixie.stop({ graceMs: 0 });

      const restarted = await start();

      invariant(
        restarted.kind === 'started',
        `nixie did not restart: ${JSON.stringify(restarted)}`,
      );

      nixie = restarted.nixie;
    },
    google,
    browser,
    get nixie() {
      return nixie;
    },
    client: setClient,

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
    startSpeech: () => {
      const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

      speechServers.defer(() => speech.stop());

      standIns['https://api.grok.com'] = speech.url;

      return speech;
    },

    // Gives nixie the key of the speech service, and starts a call from your browser.
    startCall: async (threadID?: string) => {
      const account = await actWithTap('models.connect', {
        provider: 'xai',
        label: 'Studio',
        key: 'plum-plum-plum-plum',
      });

      invariant(account.kind === 'done', account.kind);

      const connectionID = account.value.connectionID;

      await actWithTap('calls.allow', { connectionID });

      await browser.act('calls.change', { connectionID });

      const target = threadID === undefined ? undefined : { threadID };

      return startTestCall(nixie, sessionID, target);
    },
    markKnown: (place: string) => nixie.you.act('places.mark', { places: [{ place }] }),

    // How the rules decide a mail of the assistant's to this address.
    readMailRuling: async (address: string) => {
      const tested = await nixie.you.act('rules.test', {
        draft: { body: { name: 'nothing', ruling: 'deny', effects: ['nothing.matches'] } },
        action: {
          operation: 'google.mail-send',
          askedBy: await readAgentID(nixie),
          input: {},
          cause: [{ type: 'threads.thread', id: 'garden-inbox' }],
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

      return read.value.parts.map((part) => part.part);
    },
    post: (text: string) => postTestMessage(nixie.you, { message: text }),
  };
}
