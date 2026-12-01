import { expect, test } from 'bun:test';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import { buildMailSource } from '@heynixie/mail';
import {
  matchOutsideText,
  startTestMail,
  startTestMailSource,
  testMailAddress,
} from '@heynixie/mail/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { buildFastmailMailHost } from './build-fastmail-mail-host';
import { jmapSessionURL } from './mocks/jmap-api-url';
import { jmapStore } from './mocks/jmap-store';

function setupTest() {
  const token = 'fm-token-a';

  const host = buildFastmailMailHost({
    fetch: makeKeyedFetch('authorization', `Bearer ${token}`),
    sessionURL: jmapSessionURL,
    address: testMailAddress,
  });

  return {
    host,
    token,
    buildMessage: (subject: string, body: string, messageID = 'm1@site.example.org'): string =>
      [
        `Message-ID: <${messageID}>`,
        'From: Site <no-reply@site.example.org>',
        `To: ${testMailAddress}`,
        `Subject: ${subject}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
        '',
      ].join('\r\n'),

    // the mail module over this host, with its source running
    startMailbox: async () => {
      const mail = await startTestMail();

      await startTestMailSource({ ...mail, source: buildMailSource(mail.context, host) });

      // the source reads the host's state once at its start, and mail that arrives before that
      // read is old mail
      await waitFor(() => {
        expect(jmapStore.hooks.requests.length).toBeGreaterThanOrEqual(2);
      });

      return {
        mail,
        poll: () => {
          mail.clock.advance(mail.context.settings.hostPollIntervalMs);
        },
      };
    },
  };
}

test('it reads the inbox mail that arrived after the cursor, oldest first, and no other mailbox', async () => {
  const ctx = setupTest();

  jmapStore.deliver(ctx.buildMessage('Old', 'Old.', 'old@x'), '2027-03-01T00:00:00Z');

  const cursor = await ctx.host.begin();

  jmapStore.deliver(ctx.buildMessage('Later', 'Later.', 'b@x'), '2027-03-09T00:00:02Z');
  jmapStore.deliver(ctx.buildMessage('Spam', 'Spam.', 's@x'), '2027-03-09T00:00:00Z', 'junk');
  jmapStore.deliver(ctx.buildMessage('Earlier', 'Earlier.', 'a@x'), '2027-03-09T00:00:01Z');

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'changes',
    cursor: { state: jmapStore.readState() },
    mails: [
      {
        hostMessageID: 'email-4',
        receivedAt: Date.parse('2027-03-09T00:00:01Z'),
        raw: expect.any(Uint8Array),
      },
      {
        hostMessageID: 'email-2',
        receivedAt: Date.parse('2027-03-09T00:00:02Z'),
        raw: expect.any(Uint8Array),
      },
    ],
  });

  const raws = changes.kind === 'failed' ? [] : changes.mails.map((mail) => mail.raw);

  expect(raws.map((raw) => new TextDecoder().decode(raw))).toStrictEqual([
    ctx.buildMessage('Earlier', 'Earlier.', 'a@x'),
    ctx.buildMessage('Later', 'Later.', 'b@x'),
  ]);
});

test('it reads nothing when only the state moved', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.advance();

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({ kind: 'changes', cursor: { state: 's1' }, mails: [] });
});

test.each([
  ['a cursor that is not its own', { count: 3 }],
  ['a state that Fastmail forgot', { state: 's0' }],
])('it answers resynced with every inbox mail for %s', async (_name, cursor) => {
  const ctx = setupTest();

  jmapStore.deliver(ctx.buildMessage('One', 'One.', 'one@x'), '2027-03-01T00:00:00Z');
  jmapStore.deliver(ctx.buildMessage('Spam', 'Spam.', 's@x'), '2027-03-02T00:00:00Z', 'junk');
  jmapStore.deliver(ctx.buildMessage('Two', 'Two.', 'two@x'), '2027-03-03T00:00:00Z');
  jmapStore.forgetStatesBefore(1);

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toMatchObject({
    kind: 'resynced',
    cursor: { state: 's3' },
    mails: [{ hostMessageID: 'email-1' }, { hostMessageID: 'email-3' }],
  });
});

test('it answers failed for an expired token, and no reason names the token', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.writeToken('fm-token-b');

  jmapStore.hooks.isEchoingToken = true;

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason: 'Fastmail refused the token (status 401)',
  });

  expect(JSON.stringify(changes)).not.toContain(ctx.token);
});

test('it answers failed with the retry time that Fastmail names', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.hooks.failFirst.push({ status: 429, retryAfterSeconds: 90 });

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason: 'Fastmail answered with status 429',
    after: 90_000,
  });
});

test('it answers failed with the type of a JMAP method error', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.hooks.methodErrors.set('Email/changes', 'serverFail');

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason: 'Fastmail refused Email/changes: serverFail',
  });
});

test('it sends a mail through Fastmail and finds it again by its Message-ID', async () => {
  const ctx = setupTest();
  const raw = ctx.buildMessage('Re: Hello', 'Hi.', 'action-1@nixie.example.org');

  const sent = await ctx.host.send({ raw: new TextEncoder().encode(raw) });
  const found = await ctx.host.readSentTexts('action-1@nixie.example.org');
  const missing = await ctx.host.readSentTexts('action-2@nixie.example.org');

  expect(jmapStore.readSent()).toStrictEqual([raw]);
  expect([found, missing]).toStrictEqual([sent, null]);
});

test('it throws a send failure that names no token', async () => {
  const ctx = setupTest();

  jmapStore.writeToken('fm-token-b');

  jmapStore.hooks.isEchoingToken = true;

  const sending = ctx.host.send({ raw: new TextEncoder().encode(ctx.buildMessage('Hi', 'Hi.')) });

  await expect(sending).rejects.toThrow('Fastmail refused the token (status 401)');
  await expect(sending).rejects.not.toThrow(ctx.token);
});

test('it brings a password reset mail to the inbox and reads its link out, as outside text', async () => {
  const ctx = setupTest();

  const mailbox = await ctx.startMailbox();

  jmapStore.deliver(
    ctx.buildMessage(
      'Reset your password',
      'Open https://site.example.org/reset?token=abc123 to choose a new password.',
    ),
    '2027-03-09T00:00:01Z',
  );

  const listed = await waitFor(async () => {
    mailbox.poll();

    const result = await mailbox.mail.callTool('mail.list', {});

    expect(result).toMatchObject({ status: 'ok', result: { mails: [expect.anything()] } });

    return result;
  });

  const mailShape = z.object({ message: z.string() });
  const shape = z.object({ mails: z.tuple([mailShape]) });
  const record = listed.status === 'ok' ? shape.parse(listed.record) : null;
  const shortID = record?.mails[0].message ?? '';

  const opened = await mailbox.mail.callTool('mail.read', { message: shortID });

  expect(opened).toMatchObject({
    status: 'ok',
    result: {
      from: matchOutsideText('no-reply@site.example.org'),
      subject: matchOutsideText('Reset your password'),
      text: matchOutsideText('Open [L1 · site.example.org/reset] to choose a new password.'),
    },
    record: { text: expect.stringContaining('[L1 · site.example.org/reset') },
  });
});

test('it logs a refused token in the source without the token', async () => {
  const ctx = setupTest();

  const mailbox = await ctx.startMailbox();

  jmapStore.writeToken('fm-token-b');

  jmapStore.hooks.isEchoingToken = true;

  await waitFor(() => {
    mailbox.poll();

    expect(JSON.stringify(mailbox.mail.logged)).toContain('Fastmail refused the token');
  });

  expect(JSON.stringify(mailbox.mail.logged)).not.toContain(ctx.token);
});
