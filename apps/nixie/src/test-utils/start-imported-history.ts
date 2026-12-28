import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { createFixtureAuthenticator } from '@heynixie/devices/test-utils';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createFolderStorage } from '@heynixie/files';
import type { ThreadFiles } from '@heynixie/files';
import { createLiveFeeds } from '@heynixie/http-surface';
import { field } from '@heynixie/kernel';
import type { WiredReadPort } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { screenMessage } from '@heynixie/screen-page';
import { openNodeFolder } from '@heynixie/store-sqlite';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeStopHost } from '../loop/test-utils/make-stop-host.ts';
import { serveWeb } from '../serve/serve-web.ts';
import { buildNixie } from '../start/build-nixie.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { createTestStack } from './create-test-stack.ts';
import type { InstalledStore } from './write-installed-store.ts';

export async function startImportedHistory(variant: 'combined' | 'journey' = 'combined') {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'imported-history-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await copyImportedJourneyStore(folder, variant);

  const filesDir = join(folder, 'files');

  await cp(join(import.meta.dir, 'fixtures/imported/files'), filesDir, { recursive: true });

  const start = () => startCopy(store, filesDir, stack);

  const first = await start();

  return {
    ...first,
    rebuild: async () => {
      await first.stop();

      const opened = await openInlineStore(store.dataPath, { log: throwHookFailure });

      try {
        await seedStaleProjections(opened);
      } finally {
        await opened.close();
      }

      return start();
    },
  };
}

async function startCopy(store: InstalledStore, filesDir: string, stack: AsyncDisposableStack) {
  const scripted = buildScriptedProvider();
  const clock = manualClock(Date.parse('2026-03-02T12:00:00Z'));
  const live = createLiveFeeds({ clock, ids: systemIDs, log: throwHookFailure });
  const origin = 'https://nixie.example';
  const files: { reader?: ThreadFiles; isCodeFile?: WiredReadPort<[string], boolean> } = {};

  const started = await startInlineNixie(
    { ...store, homeZone: 'Australia/Sydney' },
    {
      origin,
      live,
      fileStorage: createFolderStorage(openNodeFolder(filesDir)),
      clock,
      ids: systemIDs,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
      log: throwHookFailure,
    },
    {
      buildNixie: (actors, parts) => {
        const distribution = buildNixie(actors, parts);

        files.reader = distribution.built.files.readThreadFile;
        files.isCodeFile = distribution.built.assistant.isCodeFile;

        return distribution;
      },
    },
  );

  invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;
  const stop = makeStopHost({ nixie });

  stack.defer(stop);

  const authenticator = await createFixtureAuthenticator();

  const readMessageState = async (messageID: string) => {
    const after = await nixie.you.act('conversation.read', {});

    invariant(after.kind === 'done', `the read ended ${after.kind}`);

    return after.value.find((one) => one.messageID === messageID)?.state;
  };

  const resolveFile = async (shortID: string) => {
    const subject = await nixie.host.shortIDs.resolve(shortID);

    invariant(subject !== null, `no imported file ${shortID}`);

    return subject.id;
  };

  const listFile = async (shortID: string) => {
    const file = await resolveFile(shortID);
    const listed = await nixie.you.actByName('files.list', { file, limit: 1 });

    invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

    const madeWith = z.object({ type: z.string(), id: z.string() }).nullable();
    const entry = z.object({ file: z.literal(file), madeWith });

    return z.object({ files: z.array(entry) }).parse(listed.value).files;
  };

  const openFile = (file: string) => nixie.you.actByName('files.open', { file });

  const readFileBytes = async (shortID: string) => {
    const file = await resolveFile(shortID);
    const opened = await openFile(file);

    invariant(opened.kind === 'done', `the open ended ${opened.kind}`);

    const read = await nixie.files.readOpened(file);

    return read.kind === 'read' ? read.bytes : read.kind;
  };

  return {
    stop,
    readMessageState,
    exportLog: async () => {
      const path = join(dirname(store.dataPath), `log-${crypto.randomUUID()}.db`);

      const written = await nixie.hostCommands.act('log.export', { path });

      invariant(written.kind === 'done', `the export ended ${written.kind}`);

      const rows = readTableRows(path, 'events');

      return {
        archive: rows.filter(
          (row) =>
            row['subject_type'] === 'history.thread' || row['subject_type'] === 'history.record',
        ),
        eventsFor: (kind: string, id: string) =>
          rows.filter((row) => row['kind'] === kind && row['subject_id'] === id),
      };
    },
    removeFilesFolder: () => rm(filesDir, { recursive: true }),

    askReveal: async () => {
      const session = await signInDevice(nixie, 'Laptop');

      const transport = serveWeb(nixie, { clock, live, log: throwHookFailure });

      const send = (input: string, init: RequestInit) =>
        transport.answerRequest(new Request(input, init));

      const browser = buildNixieClient({
        baseURL: origin,
        fetch: send,
        headers: { [clientHeaderName]: 'test', authorization: `Bearer ${session.token}` },
      });

      const vault = await browser.act('vault.read-entries', {});

      invariant(vault.kind === 'done', () => `the read of the vault ended ${vault.kind}`);

      const ref = vault.value.entries[0]?.refs[0];

      invariant(ref !== undefined, 'the vault holds no password');

      const request = { operation: 'secrets.reveal', input: { ref } } as const;

      const asked = await browser.session.askTap({ purpose: { kind: 'act', ...request } });

      invariant(asked.kind === 'asked', `the tap ended ${asked.kind}`);

      const evidence = await authenticator.assert(asked.options);

      const passkeyID = asked.passkeys.find(
        (one) => one.credentialID === authenticator.credentialID,
      )?.passkeyID;

      const needs = asked.tapKey;
      const kept = needs?.copies.find((one) => one.passkeyID === passkeyID);

      invariant(needs?.opens && kept, 'the passkey has a copy that opens the password');

      const client = createTestLockClient();
      const holder = { kind: 'passkey', passkeyID: authenticator.credentialID } as const;
      const privateKey = client.openCopy(kept.copy, holder, needs.salt);

      invariant(privateKey, 'the passkey opens its copy');

      const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

      invariant(key !== null, 'the lock opens');

      const tap = { evidence: z.json().parse(evidence), key: { keyID: needs.opens.keyID, key } };

      return {
        passkeyID,
        reveal: (input: { ref: string } = request.input) =>
          browser.act(request.operation, input, { tap }),
      };
    },
    listTasks: () =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.list'])
        .act('tasks.list', { include: 'all' }),
    listOpenQuestions: () =>
      nixie.host
        .capability(nixie.actors.owner, ['kernel.questions'])
        .act('kernel.questions', { state: 'open' }),
    forgetRun: (run: string) =>
      nixie.you.act('code.forget', { run: field.id('code.run').parse(run) }),
    probeCodeFile: async (shortID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      const isCodeFile = files.isCodeFile;

      invariant(subject !== null, `no imported file ${shortID}`);
      invariant(isCodeFile, 'the distribution has no code file reader');

      return nixie.host.readPorts((wired) => isCodeFile(wired, subject.id));
    },
    readThreadFile: async (shortID: string, threadID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported file ${shortID}`);
      invariant(files.reader, 'the distribution has no thread file reader');

      return files.reader.readInfo(threadID, subject.id);
    },

    listFile,
    openFile,
    resolveFile,
    readCodeRunID: async (shortID: string) => {
      const listed = await listFile(shortID);

      const madeWith = listed[0]?.madeWith;

      invariant(madeWith?.type === 'code.run', `no code run for ${shortID}`);

      return madeWith.id;
    },
    readFileBytes,
    readFileText: async (shortID: string) => {
      const bytes = await readFileBytes(shortID);

      return bytes instanceof Uint8Array ? new TextDecoder().decode(bytes) : bytes;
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

    forgetAndReadImage: async (imageID: string) => {
      const forgotten = await nixie.host
        .capability(nixie.actors.owner, ['images.forget'])
        .act('images.forget', { imageID: field.id('images.image').parse(imageID) });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);

      return nixie.host
        .capability(nixie.actors.owner, ['images.read'])
        .act('images.read', { imageID: field.id('images.image').parse(imageID) });
    },

    readMessageID: async (text: string) => {
      const read = await nixie.you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      const message = read.value.find((one) => one.state === 'present' && one.text === text);

      invariant(message !== undefined, `no message says ${text}`);

      return message.messageID;
    },
    forgetMessage: async (messageID: string) => {
      const forgotten = await nixie.you.act('conversation.forget', { messageID });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    openWidget: async (instanceID: string) => {
      const session = await signInDevice(nixie, 'Desk');

      const sessionID = session.sessionID;
      const browser = nixie.youOn(sessionID);

      const viewed = await browser.actByName('screens.view', {});

      invariant(viewed.kind === 'done', `the view ended ${viewed.kind}`);

      const screenID = z.object({ screenID: z.string() }).parse(viewed.value).screenID;

      const layout = await browser.actByName('screens.set-layout', {
        screenID,
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [{ region: 'main', column: 1, row: 1 }],
      });

      invariant(layout.kind === 'done', `the layout ended ${layout.kind}`);

      const placed = await browser.actByName('screens.place', {
        screenID,
        region: 'main',
        instanceID,
      });

      invariant(placed.kind === 'done', `the placement ended ${placed.kind}`);

      let path: string | undefined;

      const handlers = nixie.screens.view.open(
        { screenID },
        {
          sessionID,
          send: (data) => {
            const message = screenMessage.parse(JSON.parse(String(data)));

            if (message.kind === 'scene') {
              path = message.scene.layout?.regions[0]?.page?.path;
            }

            return true;
          },
          readWaitingBytes: () => 0,
          close: () => {},
        },
      );

      stack.defer(() => {
        handlers.closed();
      });

      const address = await waitFor(() => {
        invariant(path !== undefined && path !== '', 'the widget has no page');

        return path;
      });

      const folder = address.slice(0, address.indexOf('/'));

      return {
        page: await nixie.screens.page.answer(address, { origin }),
        read: (file: string) => nixie.screens.page.answer(`${folder}/${file}`, { origin }),
      };
    },

    readPublishedRevision: async (widgetID: string) => {
      const listed = await nixie.host
        .capability(nixie.actors.owner, ['screens.list-widgets'])
        .act('screens.list-widgets', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value.find((widget) => widget.widgetID === widgetID)?.publishedRevision;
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
