import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webFetchConfigSchema } from '@heynixie/connectors/web';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords } from '@heynixie/log/records';
import { buildMailSource, mailConfigSchema } from '@heynixie/mail';
import { startTestMail, startTestMailSource, testMailAddress } from '@heynixie/mail/test-utils';
import { jmapStore } from '@heynixie/mailhost-fastmail/mocks';
import { wakeRulesConfigSchema } from '@heynixie/triggers/wake';
import { waitFor } from '@zgeoff/testing';
import { createServerMail } from './create-server-mail';

async function setupTest() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-server-mail-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const credentials = await createTestCredentials(
    { connector_credentials: { fastmail: 'fm-token-a' } },
    { transport: (url, init) => fetch(url, init) },
  );

  return {
    fastmailConfig: {
      mail: mailConfigSchema.parse({
        address: testMailAddress,
        host: 'fastmail',
        credential: 'deployment:fastmail',
      }),
      wake_rules: wakeRulesConfigSchema.parse({}),
      web_fetch: webFetchConfigSchema.parse({}),
    },
    options: {
      credentials,
      config: {
        mail: mailConfigSchema.parse({ address: 'assistant@nixie.example.org' }),
        wake_rules: wakeRulesConfigSchema.parse({}),
        web_fetch: webFetchConfigSchema.parse({}),
      },
      now: () => 1000,
      dataDir,
    },
  };
}

test('it builds no mailbox for a deployment that sets no mail section', async () => {
  const ctx = await setupTest();

  const mail = createServerMail({
    ...ctx.options,
    config: { ...ctx.options.config, mail: undefined },
  });

  expect(mail).toBeNull();
});

test('it serves the mailbox from a host in memory in a test build', async () => {
  const ctx = await setupTest();

  const mail = createServerMail(ctx.options);

  const cursor = await mail?.host.begin();

  mail?.memory?.deliver({ from: 'a@x.example.org', subject: 'Hi', text: 'Hi.' });
  const changes = cursor === undefined ? null : await mail?.host.readChanges(cursor);

  expect(mail?.settings).toStrictEqual({
    address: 'assistant@nixie.example.org',
    hostPollIntervalMs: 30_000,
    wake: { window: 900_000, reply_expiry: 604_800_000 },
    linkPathChars: 24,
    textBytes: 20_000,
  });

  expect(changes).toMatchObject({ kind: 'changes', mails: [{ receivedAt: 1000 }] });
});

test('it keeps the mail of the host in the data folder across a restart', async () => {
  const ctx = await setupTest();

  const first = createServerMail(ctx.options);

  const cursor = await first?.host.begin();

  first?.memory?.deliver({ from: 'a@x.example.org', subject: 'Hi', text: 'Hi.' });
  const restarted = createServerMail(ctx.options);
  const changes = cursor === undefined ? null : await restarted?.host.readChanges(cursor);

  expect(changes).toMatchObject({ kind: 'changes', mails: [{ receivedAt: 1000 }] });
});

test('it reads Fastmail mail with the token over the session, API and download origins, and stores no token', async () => {
  const ctx = await setupTest();

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });
  const host = server?.host;

  const mail = await startTestMail();

  await startTestMailSource({
    ...mail,
    source: buildMailSource(mail.context, host ?? mail.host),
  });

  await waitFor(() => {
    expect(jmapStore.hooks.requests.length).toBeGreaterThanOrEqual(2);
  });

  jmapStore.deliver(
    [
      'Message-ID: <m1@site.example.org>',
      'From: Site <no-reply@site.example.org>',
      `To: ${testMailAddress}`,
      'Subject: Reset your password',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Open https://site.example.org/reset to choose a new password.',
      '',
    ].join('\r\n'),
    '2027-03-09T00:00:01Z',
  );

  await waitFor(async () => {
    mail.clock.advance(mail.context.settings.hostPollIntervalMs);

    const listed = await mail.callTool('mail.list', {});

    expect(listed).toMatchObject({ status: 'ok', result: { mails: [expect.anything()] } });
  });

  const records = await readRecords(mail.tasks.log, { afterSequence: 0 });

  expect(server?.memory).toBeNull();

  expect([
    ...new Set(jmapStore.hooks.requests.map((request) => `${request.method} ${request.path}`)),
  ]).toStrictEqual([
    'GET /jmap/session',
    'POST /jmap/api/',
    'GET /jmap/download/acct-1/blob-1/message.eml',
  ]);

  expect([
    ...new Set(jmapStore.hooks.requests.map((request) => request.authorization)),
  ]).toStrictEqual(['Bearer fm-token-a']);

  expect(JSON.stringify(records)).toContain('mail.received');
  expect(JSON.stringify(records)).not.toContain('fm-token-a');
  expect(JSON.stringify(mail.logged)).not.toContain('fm-token-a');
});

test('it sends a mail through Fastmail from the identity of the address, into the sent mailbox', async () => {
  const ctx = await setupTest();

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  const raw = [
    'Message-ID: <action-1@nixie.example.org>',
    `From: ${testMailAddress}`,
    'To: a@x.example.org',
    'Subject: Hi',
    '',
    'Hi.',
    '',
  ].join('\r\n');

  const sent = await server?.host.send({ raw: new TextEncoder().encode(raw) });

  expect(sent).toStrictEqual({ hostMessageID: 'email-2' });
  expect(jmapStore.readSent()).toStrictEqual([raw]);
  expect(jmapStore.readSubmissions()).toStrictEqual(['email-2']);
});

test('it answers failed, naming the origin, when the session names an API host outside api.fastmail.com', async () => {
  const ctx = await setupTest();

  jmapStore.hooks.sessionAPIURL = 'https://evilapi.fastmail.com/jmap/api/';

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  const changes = await server?.host.readChanges(null);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason:
      'Fastmail could not be reached: CredentialRefusalError: https://evilapi.fastmail.com is not an origin this credential may reach',
  });

  expect(jmapStore.hooks.requests.map((request) => request.path)).toStrictEqual(['/jmap/session']);
});

test('it logs a failed read that names the host, when the session names a download host it may not reach', async () => {
  const ctx = await setupTest();

  jmapStore.hooks.sessionDownloadURL =
    'https://lon-www.fastmailusercontent.com/jmap/download/{accountId}/{blobId}/{name}?type={type}';

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  const mail = await startTestMail();

  await startTestMailSource({
    ...mail,
    source: buildMailSource(mail.context, server?.host ?? mail.host),
  });

  await waitFor(() => {
    expect(jmapStore.hooks.requests.length).toBeGreaterThanOrEqual(2);
  });

  jmapStore.deliver(
    [
      'Message-ID: <m1@site.example.org>',
      'From: Site <no-reply@site.example.org>',
      `To: ${testMailAddress}`,
      'Subject: Term dates',
      '',
      'Term starts on Monday.',
      '',
    ].join('\r\n'),
    '2027-03-09T00:00:01Z',
  );

  await waitFor(() => {
    mail.clock.advance(mail.context.settings.hostPollIntervalMs);

    expect(mail.logged).toContainEqual({
      event: 'mail.host_read_failed',
      fields: expect.objectContaining({
        reason:
          'Fastmail could not be reached: CredentialRefusalError: https://lon-www.fastmailusercontent.com is not an origin this credential may reach',
      }),
    });
  });
});

test('it throws a send failure that names the origin, when the session names an API host outside api.fastmail.com', async () => {
  const ctx = await setupTest();

  jmapStore.hooks.sessionAPIURL = 'https://evilapi.fastmail.com/jmap/api/';

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  const raw = new TextEncoder().encode('Message-ID: <a1@nixie.example.org>\r\n\r\nHi.\r\n');

  await expect(server?.host.send({ raw })).rejects.toThrow(
    'Fastmail could not be reached: CredentialRefusalError: https://evilapi.fastmail.com is not an origin this credential may reach',
  );
});

test('it reads the session again after a refused request, so a corrected session reads mail', async () => {
  const ctx = await setupTest();

  jmapStore.hooks.sessionAPIURL = 'https://evilapi.fastmail.com/jmap/api/';

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  await server?.host.readChanges(null);

  jmapStore.hooks.sessionAPIURL = null;

  const changes = await server?.host.readChanges(null);

  expect(changes).toStrictEqual({
    kind: 'resynced',
    cursor: expect.anything(),
    mails: [],
  });
});

test('it names only the error, not its message, when the session names a URL the fetch cannot parse', async () => {
  const ctx = await setupTest();

  jmapStore.hooks.sessionUploadURL = '/jmap/maintenance';

  const server = createServerMail({ ...ctx.options, config: ctx.fastmailConfig });

  const raw = new TextEncoder().encode('Message-ID: <a1@nixie.example.org>\r\n\r\nHi.\r\n');

  await expect(server?.host.send({ raw })).rejects.toThrow(
    /^Fastmail could not be reached: TypeError$/u,
  );
});

test.each([
  ['a host outside Fastmail', 'https://jmap.other.example.org/session'],
  ['the download origin', 'https://ams-www.fastmailusercontent.com/jmap/session'],
  ['a regional API host', 'https://ams.api.fastmail.com/jmap/session'],
])('it refuses a session URL on %s before any request', async (_case, sessionURL) => {
  const ctx = await setupTest();

  const create = () =>
    createServerMail({
      ...ctx.options,
      config: {
        ...ctx.options.config,
        mail: mailConfigSchema.parse({
          address: testMailAddress,
          host: 'fastmail',
          credential: 'deployment:fastmail',
          session_url: sessionURL,
        }),
      },
    });

  expect(create).toThrow("which is not Fastmail's session origin");
  expect(jmapStore.hooks.requests).toStrictEqual([]);
});

test('it refuses the fastmail host whose credential the secrets file lacks', async () => {
  const ctx = await setupTest();

  const create = () =>
    createServerMail({
      ...ctx.options,
      config: {
        ...ctx.options.config,
        mail: mailConfigSchema.parse({
          address: 'assistant@nixie.example.org',
          host: 'fastmail',
          credential: 'deployment:nofastmail',
        }),
      },
    });

  expect(create).toThrow('mail.credential');
});
