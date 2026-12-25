import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { addStoryPasskey } from './add-story-passkey.ts';
import { HOUR_MS } from './constants.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTap } from './write-story-tap.ts';
import { writeStoryTask } from './write-story-task.ts';

type ActWithTap = (operation: string, input: JsonObject) => ReturnType<StoryNixie['actOn']>;

const CHECK = 'google.check-accounts';

const CLIENT = {
  clientID: 'orchard-1.apps.googleusercontent.com',
  clientSecret: 'orchard-client-pippin',
};

// A sign-in that you give up on Google's page, an account that you connect and forget, and a client that
// you take away. The next account is turned off and on, and its sign-in ends, which a task and the
// conversation hear, and then you sign in to it again.
export const GOOGLE_STORY: StoryPart = {
  feature: 'google',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    const issued = await nixie.actAs('host', 'devices.issue-operator-code', { sessionKind: 'app' });

    const laptop = await enrolStoryDevice(
      nixie,
      { clientActionID: 'laptop-1', deviceName: 'Greenhouse laptop' },
      issued,
    );

    const sessionID = laptop.sessionID;

    const passkey = await addStoryPasskey(nixie, sessionID, {
      clientActionID: 'passkey-1',
      by: { kind: 'sign-in-code' },
    });

    const actWithTap: ActWithTap = async (operation, input) => {
      const presence = await writeStoryTap(nixie, sessionID, passkey.authenticator, {
        kind: 'act',
        operation,
        inputDigest: operation,
      });

      return nixie.actOn(sessionID, operation, input, presence);
    };

    await actWithTap('google.set-client', CLIENT);

    const refused = await writeBegun(actWithTap, {});

    await nixie.finishSignIn({
      sessionID,
      state: refused,
      code: null,
      error: 'access_denied',
      issuer: null,
    });

    const forgotten = await writeConnected(nixie, sessionID, () => writeBegun(actWithTap, {}));

    await nixie.actOn(sessionID, 'google.forget-account', { accountID: forgotten });
    await nixie.runWorker('secrets.remove-secrets');
    await nixie.actOn(sessionID, 'google.remove-client', {});

    await actWithTap('google.set-client', CLIENT);

    const accountID = await writeConnected(nixie, sessionID, () => writeBegun(actWithTap, {}));

    await nixie.runWorker(CHECK);
    await nixie.actOn(sessionID, 'google.turn-off', { accountID });

    await actWithTap('google.turn-on', { accountID });
    await writeEnded(nixie);
    await writeConnected(nixie, sessionID, () => writeBegun(actWithTap, { accountID }));
  },
  reads: [{ operation: 'google.list-accounts', input: {} }],
};

const begun = z.object({ authorizeURL: z.string() });

// Begins a sign-in, and returns the state that Google would send your browser back with.
async function writeBegun(actWithTap: ActWithTap, input: JsonObject): Promise<string> {
  const asked = await actWithTap('google.connect', input);

  const authorizeURL = begun.parse(asked).authorizeURL;

  const state = new URL(authorizeURL).searchParams.get('state');

  invariant(state !== null, 'the sign-in has a state');

  return state;
}

const listedAccount = z.object({ accountID: z.string() });
const accountList = z.object({ accounts: z.tuple([listedAccount]) });

async function writeConnected(
  nixie: StoryNixie,
  sessionID: string,
  begin: () => Promise<string>,
): Promise<string> {
  const finished = await nixie.finishSignIn({
    sessionID,
    state: await begin(),
    code: 'orchard-code',
    error: null,
    issuer: 'https://accounts.google.com',
  });

  invariant(finished.kind === 'finished', `the sign-in ended ${JSON.stringify(finished)}`);

  const listed = await nixie.act('google.list-accounts', {});

  const [account] = accountList.parse(listed).accounts;

  return account.accountID;
}

// Google ends the sign-in when nixie renews it, and a task runs without the account.
async function writeEnded(nixie: StoryNixie): Promise<void> {
  nixie.advance(8 * 24 * HOUR_MS);

  await nixie.runWorker('secrets.renew-sign-ins');

  await writeStoryTask(nixie, {
    name: 'Sort the seed orders',
    brief: 'Say which orders came.',
    context: { persona: false, memory: false },
  });

  nixie.queueAnswers({ text: 'None came.' });

  await nixie.runWorker('threads.tasks-1');

  nixie.queueAnswers({ text: 'I heard.' });

  await nixie.runWorker('threads.conversation-1');
}
