import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { createGoogle } from '@heynixie/google';
import { startStandInGoogle } from '@heynixie/google/test-utils';
import type { StandInAccount } from '@heynixie/google/test-utils';
import { buildSubjectsService, manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { timers } from '@heynixie/timers';
import { runImport } from '@heynixie/v1-import';
import {
  createKernelTestTarget,
  createV1Source,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createV1GoogleContents } from './test-utils/create-v1-google-contents.ts';
import type { V1GoogleSeeds } from './test-utils/create-v1-google-contents.ts';
import { v1Google } from './v1-google.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-google-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const google = startStandInGoogle();

  onTestFinished(() => google.stop());

  // The secrets service and the bench of the newest start.
  const latest: {
    service: SecretsService | null;
    bench: ReturnType<typeof buildBench> | null;
  } = { service: null, bench: null };

  const readService = () => {
    invariant(latest.service !== null, 'the secrets service was built');

    return latest.service;
  };

  const kernel = createKernelTestTarget({
    network: withSecrets(google.network, {
      fetch: (...given) => readService().unsealing.fetch(...given),
      connect: (...given) => readService().unsealing.connect(...given),
    }),
    build: (actors) => {
      const returnURL = 'https://nixie.example.org/sign-in/return';

      const service = secrets.create({
        alsoKnown: new Set(),
        browsers: {
          isSessionOpen: () => Promise.resolve(true),
          sessionType: 'desk.session',
          returnURL,
        },
      });

      const bench = buildBench({ runStep: (step) => step.commit(() => Promise.resolve()) });

      latest.service = service;
      latest.bench = bench;

      const feature = createGoogle({
        news: { threadID: 'home' },
        runType: 'bench.job',
        ownerName: 'Wren',
        clock: manualClock(0),
        readZone: () => Promise.resolve('Pacific/Auckland'),
        readShortID: () => Promise.resolve('gac_4k2p'),
        returnURL,
        tagLinks: null,
        reader: null,
        gmailPollIntervalMs: 120_000,
        breakNoticeMs: 172_800_000,
        replyExpiryMs: 604_800_000,
        wakeWindowMs: 600_000,
      });

      return {
        features: [feature.feature, bench.feature],
        services: [
          service,
          timers.create(),
          buildSubjectsService('desk', ['session']),
          files.create({
            storage: createOutsideStorage().storage,
            userID: actors.owner.id,
            threadType: 'threads.thread',
            opensUploads: () => true,
            scrubBytes: (bytes) => bytes,
            uploads: [{ types: ['text/csv'], maxBytes: 1024 }],
          }),
          threads.create({
            actorID: actors.assistant.id,
            userID: actors.owner.id,
            operationsFor: () => [],
            isKindNamed: () => true,
            wakeLimit: { times: 9, tells: 'home' },
          }),
        ],
      };
    },
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  // Returns once every worker sleeps and no request is out.
  const settle = async (): Promise<void> => {
    let isOut = true;

    while (isOut) {
      await waitForQuiet();

      isOut = await google.waitForAnswers();
    }
  };

  const handedAccountIDs: (readonly string[])[] = [];

  return {
    google,
    clock: kernel.clock,
    handedAccountIDs,

    // Imports a stopped synthetic v1 through the general importer.
    importV1: async (
      seeds: Omit<V1GoogleSeeds, 'deploymentKeyText'>,
      extraSQL: readonly string[] = [],
    ) => {
      const deploymentKeyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

      const contents = await createV1GoogleContents({ deploymentKeyText, ...seeds });

      const source = await createV1Source(folder, {
        deploymentKeyText,
        withErasure: true,
        extraKeys: contents.extraKeys,
        extraSQL: [...contents.extraSQL, ...extraSQL],
      });

      const importer = v1Google({
        onAccounts: (accountIDs) => {
          handedAccountIDs.push([...accountIDs]);
        },
      });

      return runImport({ ...source, targetPath, targetKeyFile }, [importer], kernel.target);
    },

    // Starts the imported store as nixie start does, and acts as you, from your browser.
    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const started = await kernel.startImported(
        opened.store,
        openLocalKeyRing(new Uint8Array(32).fill(3)),
      );

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      const host = started.host;

      onTestFinished(async () => {
        await host.stop({ graceMs: 0 });
      });

      const owner = host.actors.get('owner');
      const bench = latest.bench;

      invariant(owner !== undefined && bench !== null, 'the import kept an owner');

      // The thread that hears the news of an account.
      await host.writePorts((wired) => bench.work.open(wired, { id: 'home', cause: [] }));

      const you = host.capability(
        owner,
        [
          'google.connect',
          'google.forget-account',
          'google.list-accounts',
          'google.mail-search',
          'google.set-client',
          'google.turn-on',
        ],
        { cause: [{ type: 'desk.session', id: 'laptop' }] },
      );

      await settle();

      const listAccounts = async () => {
        const listed = await you.act('google.list-accounts', {});

        invariant(listed.kind === 'done', () => `no list: ${JSON.stringify(listed)}`);

        return listed.value.accounts;
      };

      return {
        act: you.act,
        settle,
        listAccounts,

        // Sets the client, then signs in on Google's page to the one account that came over.
        signInAgain: async (account: StandInAccount) => {
          await you.act('google.set-client', {
            clientID: 'sprouts-1.apps.googleusercontent.com',
            clientSecret: 'client-secret-marrow',
          });

          const [known] = await listAccounts();

          invariant(known !== undefined, 'an account came over');

          const begun = await you.act('google.connect', { accountID: known.accountID });

          invariant(begun.kind === 'done', () => `no sign-in: ${JSON.stringify(begun)}`);

          const back = await google.agree(
            z.object({ authorizeURL: z.string() }).parse(begun.value).authorizeURL,
            account,
          );

          const finished = await readService().finishSignIn({
            sessionID: 'laptop',
            state: back.get('state') ?? '',
            code: back.get('code'),
            error: back.get('error'),
            issuer: back.get('iss'),
          });

          await settle();

          return finished.kind;
        },
      };
    },
  };
}

test('it brings in an account under its v1 ID, which waits for you to sign in again', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1({
    connections: [
      {
        connectionID: 'c-1',
        shortID: 'plum7orchd',
        lastWorkedAtMs: 4000,
        grantedScopes: '["gmail.modify"]',
        missingScopes:
          '[{"scope":"drive","reason":"api_disabled"},{"scope":"calendar.events","reason":"not_granted"}]',
      },
    ],
    addresses: ['c-1', 'c-1'],
  });

  const nixie = await ctx.startImported();

  expect(imported.kind).toBe('imported');

  await expect(nixie.listAccounts()).resolves.toMatchObject([
    {
      accountID: 'c-1',
      address: 'robin@library.example',
      isOn: true,
      state: 'ended',
      lastWorkedAtMs: 4000,

      // Drive was granted, though its API was off.
      permissions: {
        gmail: 'granted',
        calendar: 'left-out',
        'calendar-list': 'left-out',
        drive: 'granted',
      },
    },
  ]);
});

test('it reads nothing of an account in Google until you sign in again, and a tool says so', async () => {
  const ctx = setupTest();

  await ctx.importV1({ connections: [{ connectionID: 'c-1', shortID: 'plum7orchd' }] });

  const nixie = await ctx.startImported();

  // Past the time when nixie renews a sign-in that nothing used.
  for (let day = 0; day < 9; day += 1) {
    ctx.clock.advance(86_400_000);

    await nixie.settle();
  }

  const searched = await nixie.act('google.mail-search', { query: 'ladder' });
  const [account] = await nixie.listAccounts();

  expect(searched).toMatchObject({ kind: 'refused', refusal: { kind: 'sign-in-again' } });

  expect({
    state: account?.state,
    asked: ctx.google.requests
      .map((request) => request.address)
      .filter((address) => address !== 'https://oauth2.googleapis.com/token'),
  }).toStrictEqual({ state: 'ended', asked: [] });
});

test('it works under the same ID once you set the client and sign in again', async () => {
  const ctx = setupTest();

  await ctx.importV1({ connections: [{ connectionID: 'c-1', shortID: 'plum7orchd' }] });

  const nixie = await ctx.startImported();
  const finished = await nixie.signInAgain({ subject: '1001', address: 'robin@library.example' });
  const searched = await nixie.act('google.mail-search', { query: 'ladder' });
  const accounts = await nixie.listAccounts();

  expect({
    finished,
    searched: searched.kind,
    accounts: accounts.map((account) => `${account.accountID} ${account.state}`),
  }).toStrictEqual({
    finished: 'finished',
    searched: 'done',
    accounts: ['c-1 working'],
  });
});

test("it ends v1's sign-in at Google when you forget the account", async () => {
  const ctx = setupTest();

  await ctx.importV1({
    connections: [{ connectionID: 'c-1', shortID: 'plum7orchd', refreshToken: 'refresh-kale-1' }],
  });

  const nixie = await ctx.startImported();
  const [account] = await nixie.listAccounts();

  invariant(account !== undefined, 'the account came over');

  await nixie.act('google.forget-account', { accountID: account.accountID });

  await waitFor(() => {
    const revoked = ctx.google.requests
      .filter((request) => request.address === 'https://oauth2.googleapis.com/revoke')
      .map((request) => new URLSearchParams(request.body).get('token'));

    expect(revoked).toStrictEqual(['refresh-kale-1']);
  });
});

test('it leaves an account off that you turned off in v1, also once you sign in again', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1({
    connections: [{ connectionID: 'c-1', shortID: 'plum7orchd', offAtMs: 3000 }],
  });

  const nixie = await ctx.startImported();

  await nixie.signInAgain({ subject: '1001', address: 'robin@library.example' });

  invariant(imported.kind === 'imported', 'the import ran');

  expect(imported.manifest.counts).toMatchObject({
    'google.accounts': 1,
    'google.accountsOff': 1,
  });

  await expect(nixie.listAccounts()).resolves.toMatchObject([{ accountID: 'c-1', isOn: false }]);
});

test('it hands on only the accounts that came over and are on', async () => {
  const ctx = setupTest();

  await ctx.importV1({
    connections: [
      { connectionID: 'c-1', shortID: 'plum7orchd' },
      { connectionID: 'c-2', shortID: 'signagain1', status: 'needs_consent' },
      { connectionID: 'c-3', shortID: 'turnedoff1', offAtMs: 3000 },
      { connectionID: 'c-4', shortID: 'unfinished', isUnfinished: true },
      { connectionID: 'c-5', shortID: 'unreadable', isKeyLost: true },
      { connectionID: 'c-6', shortID: 'tidetables', connectorID: 'mcp' },
    ],
  });

  expect(ctx.handedAccountIDs).toStrictEqual([['c-1', 'c-2']]);
});

test('it reports each account that stays behind, and what you do by hand, with no address or sign-in', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1({
    connections: [
      { connectionID: 'c-1', shortID: 'plum7orchd' },
      {
        connectionID: 'c-2',
        shortID: 'forgotten1',
        account: null,
        refreshToken: null,
        status: 'forgotten',
        binding: 'removed',
      },
      { connectionID: 'c-3', shortID: 'unfinished', isUnfinished: true },
      { connectionID: 'c-4', shortID: 'unreadable', isKeyLost: true },
      { connectionID: 'c-5', shortID: 'tidetables', connectorID: 'mcp' },
    ],
    addresses: ['c-1', 'c-5'],
    clients: [{ connectorID: 'google' }, { connectorID: 'mcp' }],
  });

  invariant(imported.kind === 'imported', 'the import ran');

  expect({
    connections: imported.manifest.excluded
      .filter((entry) => entry.table === 'connections')
      .map((entry) => entry.reason),
    byHand: imported.manifest.followUps
      .filter((step) => step.kind === 'by-hand')
      .map((step) => step.detail),
  }).toStrictEqual({
    connections: [
      'Google account forgotten1: you forgot it in v1',
      'Google account unfinished: its sign-in was never finished in v1',
      "Google account unreadable: what v1 kept of it can't be read. Connect it again in v2",
      expect.stringContaining('about an MCP server'),
    ],
    byHand: [
      expect.stringContaining('https://<your nixie>/sign-in/return'),
      expect.stringContaining('Set your Google client'),
      expect.stringContaining('sign in again to each Google account that came over: plum7orchd.'),
    ],
  });

  expect(JSON.stringify(imported.manifest)).not.toMatch(/library\.example|refresh-radish/u);
});

test('it brings in nothing from a v1 with no connections', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1({ connections: [], clients: [] });
  const nixie = await ctx.startImported();

  invariant(imported.kind === 'imported', 'the import ran');

  expect(imported.manifest.followUps.filter((step) => step.kind === 'by-hand')).toStrictEqual([]);

  await expect(nixie.listAccounts()).resolves.toStrictEqual([]);
});

test('it refuses a v1 whose connections hold a value that v1 never wrote, and names the column alone', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1({ connections: [{ connectionID: 'c-1', shortID: 'plum' }] }, [
    "UPDATE connections SET granted_scopes = 'robin@library.example'",
  ]);

  expect(imported).toMatchObject({
    kind: 'refused',
    refusals: [
      {
        code: 'source-damaged',
        detail:
          "v1's Google accounts can't be read: a value that v1 never wrote is in granted_scopes. Restore the v1 data from a backup taken by v1, and import again.",
      },
    ],
  });
});
