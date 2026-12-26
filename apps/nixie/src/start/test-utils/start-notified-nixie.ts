import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeDesktop } from '@heynixie/computer/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { checkNetworkPass } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createAccountSite } from '../../computer/test-utils/create-account-site.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { signInDevice } from './sign-in-device.ts';
import { startTestNixie } from './start-test-nixie.ts';

const PUSH_ORIGIN = 'https://push.example.test';

interface PostedPush {
  readonly url: string;
  readonly body: Uint8Array;
  readonly atMs: number;
}

// The standard distribution with no model, a desktop in memory, a page that says it is on screen when
// the test says so, and a push service that records each push in place of the network.
export async function startNotifiedNixie() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-notified-'));

  const stack = createTestStack();

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);

  const clock = buildJourneyClock(Date.now());
  const posted: PostedPush[] = [];
  const page: { shownAtMs: number | null } = { shownAtMs: null };

  const network: Network = {
    localOrigins: new Set(),
    fetch: (pass, url, init) => {
      checkNetworkPass(pass, url);

      // nixie also asks for the exchange rates, which are no push
      if (new URL(url).origin !== PUSH_ORIGIN) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }

      posted.push({
        url,
        body: init?.body instanceof Uint8Array ? init.body : new Uint8Array(),
        atMs: clock.now(),
      });

      return Promise.resolve(new Response(null, { status: 201 }));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const desktop = await createFakeDesktop();

  const started = await startTestNixie({
    config: { dataPath: store.dataPath, rootKeyPath: store.rootKeyPath, homeZone: 'UTC' },
    network,
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      origin: 'https://nixie.example',
      readLastShownAtMs: () => page.shownAtMs,
      computer: { runtime: desktop.runtime, image: 'computer:1' },
    },
  });

  invariant(started.kind === 'started', `the start was refused: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const conversation = nixie.host.capability(
    nixie.actors.assistant,
    [
      'rules.propose-mandate',
      'computer.browser-open',
      'computer.hand-over',
      'computer.cancel-hand-over',
    ],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  return {
    nixie,
    clock,
    page,
    posted,

    // Moves the clock 5 seconds at a time until the check holds. A push that is out counts its own time
    // limit on the clock, so the clock stands still until that push has ended.
    passUntil: (check: () => boolean) =>
      waitFor(
        async () => {
          const activity = await nixie.you.act('kernel.activity', { newestFirst: true });

          invariant(activity.kind === 'done', () => `the activity read ended ${activity.kind}`);

          const isPushOut = activity.value.records.some(
            (record) => record.operation === 'notifications.push' && record.result === 'sending',
          );

          if (!isPushOut) {
            clock.advance(5000);
          }

          invariant(check(), 'the clock has not moved far enough');
        },
        { intervalMs: 100 },
      ),

    // Signs a browser in and turns its notifications on.
    addBrowser: async (deviceName: string) => {
      const session = await signInDevice(nixie, deviceName);

      const browser = createTestBrowser(PUSH_ORIGIN);

      const turnedOn = await nixie
        .youOn(session.sessionID)
        .act('notifications.turn-on', browser.registration);

      invariant(turnedOn.kind === 'done', `turning on ended ${JSON.stringify(turnedOn)}`);

      return {
        you: nixie.youOn(session.sessionID),
        listReceived: () =>
          posted
            .filter((push) => push.url === browser.registration.endpoint)
            .map((push) => browser.readPush(push.body)),
      };
    },

    // Has the conversation propose a rule, whose card takes a tap, so it alerts.
    raiseCard: async () => {
      const asked = await conversation.act('rules.propose-mandate', {
        title: 'Garden notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      });

      invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

      return asked;
    },

    // Signs up at a site whose form stays where it is, so the entry stays unfinished.
    leaveSignUp: async () => {
      createAccountSite(desktop);

      const opened = await conversation.act('computer.browser-open', {
        url: 'https://library.example/join-full',
      });

      invariant(opened.kind === 'done', () => `the page ended ${JSON.stringify(opened)}`);

      const signedUp = await nixie.you.act('vault.sign-up', {
        viewID: opened.value.viewID,
        submit: 'E3',
        label: 'Library card',
        username: 'marlow',
      });

      invariant(
        signedUp.kind === 'done' && signedUp.value.isPending,
        () => `the sign-up ended ${JSON.stringify(signedUp)}`,
      );
    },

    // Has the conversation open a page, and ask you to take the desktop over.
    askToTakeOver: async () => {
      desktop.web.set('https://tide.example/', {});

      const opened = await conversation.act('computer.browser-open', {
        url: 'https://tide.example/',
      });

      const asked = await conversation.act('computer.hand-over', {
        reason: 'The shop asks a word',
      });

      invariant(opened.kind === 'done', () => `the page ended ${JSON.stringify(opened)}`);
      invariant(asked.kind === 'done', () => `the ask ended ${JSON.stringify(asked)}`);
    },

    // Has the conversation take back its ask.
    withdrawAsk: async () => {
      const withdrawn = await conversation.act('computer.cancel-hand-over', {});

      invariant(
        withdrawn.kind === 'done',
        () => `the withdrawal ended ${JSON.stringify(withdrawn)}`,
      );
    },
  };
}
