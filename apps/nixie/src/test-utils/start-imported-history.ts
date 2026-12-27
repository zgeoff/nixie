import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createFixtureAuthenticator } from '@heynixie/devices/test-utils';
import { createFolderStorage } from '@heynixie/files';
import { field } from '@heynixie/kernel';
import type { Presence } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { openNodeFolder } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { createTestStack } from './create-test-stack.ts';

export async function startImportedHistory() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'imported-history-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await copyImportedJourneyStore(folder, 'combined');

  const filesDir = join(folder, 'files');

  await cp(join(import.meta.dir, 'fixtures/imported/files'), filesDir, { recursive: true });

  const scripted = buildScriptedProvider();

  const started = await startInlineNixie(
    { ...store, homeZone: 'Australia/Sydney' },
    {
      origin: 'https://nixie.example',
      fileStorage: createFolderStorage(openNodeFolder(filesDir)),
      clock: manualClock(Date.parse('2026-03-02T12:00:00Z')),
      ids: systemIDs,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
      log: throwHookFailure,
    },
  );

  invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const authenticator = await createFixtureAuthenticator();

  return {
    removeFilesFolder: () => rm(filesDir, { recursive: true }),

    // Taps the passkey that v1 held, in the one signed-in browser.
    tapPasskey: async () => {
      const purpose = { kind: 'act', operation: 'rules.change', inputDigest: 'a rule' } as const;

      const listed = await nixie.you.act('devices.list', {});

      invariant(listed.kind === 'done', () => `the list of browsers ended ${listed.kind}`);

      const sessionID = listed.value[0]?.sessionID;

      invariant(sessionID !== undefined, 'no browser is signed in');

      const asked = await nixie.devices.taps.ask({ sessionID, purpose });

      invariant(asked.kind === 'asked', () => `no tap was asked for: ${asked.kind}`);

      const evidence = await authenticator.assert(asked.options);

      return nixie.devices.taps.verify({ sessionID, purpose, evidence });
    },

    // Shows the password of the one entry, with what a tap of a passkey opens.
    showPassword: async (passkeyID: string, presence: Presence) => {
      const vault = await nixie.you.act('vault.read-entries', {});

      invariant(vault.kind === 'done', () => `the read of the vault ended ${vault.kind}`);

      const ref = vault.value.entries[0]?.refs[0];

      invariant(ref !== undefined, 'the vault holds no password');

      const needs = await nixie.tapKeys.readNeeds({ operation: 'secrets.reveal', input: { ref } });

      const kept = needs?.copies.find((one) => one.passkeyID === passkeyID);

      invariant(needs?.opens && kept, 'the passkey has a copy that opens the password');

      const client = createTestLockClient();
      const holder = { kind: 'passkey', passkeyID: authenticator.credentialID } as const;
      const privateKey = client.openCopy(kept.copy, holder, needs.salt);

      invariant(privateKey, 'the passkey opens its copy');

      const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

      invariant(key !== null, 'the lock opens');

      const shown: { result: unknown } = { result: null };

      await nixie.tapKeys.run(
        { keyID: needs.opens.keyID, key, passkeyID },
        needs.for,
        async (noteAction) => {
          shown.result = await nixie.you.act(
            'secrets.reveal',
            { ref },
            { onStarted: noteAction, presence },
          );

          return true;
        },
      );

      return shown.result;
    },
    listTasks: () =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.list'])
        .act('tasks.list', { include: 'all' }),
    listOpenQuestions: () =>
      nixie.host
        .capability(nixie.actors.owner, ['kernel.questions'])
        .act('kernel.questions', { state: 'open' }),
    issueOperatorCode: () => nixie.hostCommands.act('devices.issue-operator-code', {}),
    enrol: (code: string) =>
      nixie.openCapability({ kind: 'signed-out' }).actByName('devices.enrol', {
        clientActionID: 'enrol-laptop',
        code,
        deviceName: 'Laptop',
      }),

    // Opens a file by the ID v1 gave it, as the assistant in a thread.
    openFile: async (shortID: string, threadID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported file ${shortID}`);

      return nixie.host
        .capability(nixie.actors.assistant, ['files.open'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('files.open', { file: subject.id });
    },

    // The text of a file by the ID v1 gave it, as the web route reads it once you opened it.
    readFileText: async (shortID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported file ${shortID}`);

      const read = await nixie.files.readOpened(subject.id);

      return read.kind === 'read' ? new TextDecoder().decode(read.bytes) : read.kind;
    },
    readMoment: async (shortID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported moment ${shortID}`);

      return nixie.host
        .capability(nixie.actors.owner, ['moments.read'])
        .actByName('moments.read', { momentID: subject.id, include: 'all' });
    },
    readImage: async (shortID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported picture ${shortID}`);

      const read = await nixie.host
        .capability(nixie.actors.owner, ['images.read'])
        .act('images.read', { imageID: field.id('images.image').parse(subject.id) });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },

    forgetImage: async (imageID: string) => {
      const forgotten = await nixie.host
        .capability(nixie.actors.owner, ['images.forget'])
        .act('images.forget', { imageID: field.id('images.image').parse(imageID) });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // Forgets the message of the conversation that says exactly the text.
    forgetMessage: async (text: string) => {
      const owner = nixie.host.capability(
        nixie.actors.owner,
        ['conversation.read', 'kernel.forget'],
        { cause: [{ type: 'threads.thread', id: 'conversation' }] },
      );

      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      const message = read.value.find((one) => one.state === 'present' && one.text === text);

      invariant(message !== undefined, `no message says ${text}`);

      const forgotten = await owner.act('kernel.forget', {
        subject: { type: 'threads.message', id: message.messageID },
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // Acts on the screens as you, and gives the value, or what refused it.
    actOnScreens: async (
      operation:
        | 'screens.publish-widget'
        | 'screens.write-widget'
        | 'screens.read-widget'
        | 'screens.edit-widget',
      input: unknown,
    ): Promise<unknown> => {
      const result = await nixie.host
        .capability(nixie.actors.owner, [operation])
        .actByName(operation, input);

      return result.kind === 'done' ? result.value : result;
    },
  };
}
