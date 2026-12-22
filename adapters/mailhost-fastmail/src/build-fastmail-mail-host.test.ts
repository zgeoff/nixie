import { expect, test } from 'bun:test';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import type { HostCursor } from '@heynixie/mail';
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
import { jmapAPIURL, jmapSessionURL } from './mocks/jmap-api-url';
import { jmapStore } from './mocks/jmap-store';

function setupTest() {
  const token = 'fm-token-a';

  const host = buildFastmailMailHost({
    fetch: makeKeyedFetch('authorization', `Bearer ${token}`),
    sessionURL: jmapSessionURL,
    address: testMailAddress,
    readLimits: { batchBytes: 32 * 1024, readableBytes: 30 * 1024 },
  });

  return {
    host,
    token,
    buildMessage: (
      subject: string,
      body: string,
      messageID = 'm1@site.example.org',
      to = testMailAddress,
    ): string =>
      [
        `Message-ID: <${messageID}>`,
        'From: Site <no-reply@site.example.org>',
        `To: ${to}`,
        `Subject: ${subject}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
        '',
      ].join('\r\n'),

    withDeliveredTo: (raw: string, deliveredTo: string): string =>
      `X-Delivered-To: ${deliveredTo}\r\n${raw}`,

    // one read of the host, as its batch
    readBatch: async (cursor: HostCursor) => {
      const changes = await host.readChanges(cursor);

      const mailSchema = z.object({ hostMessageID: z.string(), raw: z.instanceof(Uint8Array) });

      const batch = z
        .object({
          kind: z.enum(['changes', 'resynced']),
          cursor: z.json(),
          mails: z.array(mailSchema),
        })
        .parse(changes);

      return { ...batch, ids: batch.mails.map((mail) => mail.hostMessageID) };
    },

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
    cursor: { state: jmapStore.readState(), pending: [], resync: null },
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

  expect(changes).toStrictEqual({
    kind: 'changes',
    cursor: { state: 's1', pending: [], resync: null },
    mails: [],
  });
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
    cursor: { state: 's3', pending: [], resync: { after: 'email-3' } },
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

test('it hands over a stand-in for a message over the size it reads, and the mail behind it', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.deliver(
    ctx.buildMessage('Huge', 'x'.repeat(30 * 1024 + 1024), 'huge@x'),
    '2027-03-09T00:00:01Z',
  );

  jmapStore.deliver(ctx.buildMessage('Small', 'Small.', 'small@x'), '2027-03-09T00:00:02Z');

  const batch = await ctx.readBatch(cursor);

  expect(batch.ids).toStrictEqual(['email-1', 'email-2']);

  expect(batch.mails.map((mail) => new TextDecoder().decode(mail.raw))).toStrictEqual([
    [
      'Message-ID: <huge@x>',
      'From: no-reply@site.example.org',
      'Date: Tue, 09 Mar 2027 00:00:01 GMT',
      'Subject: Huge',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'This message is 1 MiB, which is too large for nixie to read, so only its sender and subject are shown.',
      '',
    ].join('\r\n'),
    ctx.buildMessage('Small', 'Small.', 'small@x'),
  ]);

  expect(jmapStore.hooks.requests.map((request) => request.path)).not.toContain(
    '/jmap/download/acct-1/blob-1/message.eml',
  );
});

test('it delivers a mail once that moved from junk to the inbox after the host first saw it', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  const spam = jmapStore.deliver(
    ctx.buildMessage('Moved', 'Moved.'),
    '2027-03-09T00:00:01Z',
    'junk',
  );

  const first = await ctx.readBatch(cursor);

  jmapStore.move(spam, 'inbox');

  const second = await ctx.readBatch(first.cursor);
  const third = await ctx.readBatch(second.cursor);

  expect([first.ids, second.ids, third.ids]).toStrictEqual([[], ['email-1'], []]);
});

test('it reads every inbox mail of a resync when the server cuts the page size down', async () => {
  const ctx = setupTest();

  jmapStore.deliver(ctx.buildMessage('One', 'One.', 'one@x'), '2027-03-01T00:00:00Z');
  jmapStore.deliver(ctx.buildMessage('Two', 'Two.', 'two@x'), '2027-03-02T00:00:00Z');

  jmapStore.hooks.queryLimit = 1;

  const first = await ctx.readBatch({ count: 3 });
  const second = await ctx.readBatch(first.cursor);
  const third = await ctx.readBatch(second.cursor);

  expect([first.ids, second.ids, third.ids]).toStrictEqual([['email-1'], ['email-2'], []]);
  expect(third.cursor).toStrictEqual({ state: 's2', pending: [], resync: null });
});

test('it skips no mail of a resync when an earlier mail leaves the inbox between reads', async () => {
  const ctx = setupTest();
  const first = jmapStore.deliver(ctx.buildMessage('One', 'One.', 'one@x'), '2027-03-01T00:00:00Z');

  jmapStore.deliver(ctx.buildMessage('Two', 'Two.', 'two@x'), '2027-03-02T00:00:00Z');
  jmapStore.deliver(ctx.buildMessage('Three', 'Three.', 'three@x'), '2027-03-03T00:00:00Z');
  jmapStore.deliver(ctx.buildMessage('Four', 'Four.', 'four@x'), '2027-03-04T00:00:00Z');

  jmapStore.hooks.queryLimit = 2;

  const firstBatch = await ctx.readBatch({ count: 3 });

  jmapStore.destroy(first);

  const secondBatch = await ctx.readBatch(firstBatch.cursor);
  const thirdBatch = await ctx.readBatch(secondBatch.cursor);

  expect([firstBatch.ids, secondBatch.ids, thirdBatch.ids]).toStrictEqual([
    ['email-1', 'email-2'],
    ['email-3', 'email-4'],
    [],
  ]);
});

test('it starts the resync again when the mail that it stopped after is gone', async () => {
  const ctx = setupTest();
  const first = jmapStore.deliver(ctx.buildMessage('One', 'One.', 'one@x'), '2027-03-01T00:00:00Z');

  jmapStore.deliver(ctx.buildMessage('Two', 'Two.', 'two@x'), '2027-03-02T00:00:00Z');

  jmapStore.hooks.queryLimit = 1;

  const firstBatch = await ctx.readBatch({ count: 3 });

  jmapStore.destroy(first);

  const secondBatch = await ctx.readBatch(firstBatch.cursor);

  expect([firstBatch.ids, secondBatch.ids]).toStrictEqual([['email-1'], ['email-2']]);
});

test('it hands over at most 25 mails in a read, and the rest in the reads after it', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  for (let index = 1; index <= 30; index += 1) {
    const subject = `Mail ${String(index)}`;

    jmapStore.deliver(
      ctx.buildMessage(subject, subject, `m${String(index)}@x`),
      `2027-03-09T00:00:${String(index).padStart(2, '0')}Z`,
    );
  }

  const first = await ctx.readBatch(cursor);
  const second = await ctx.readBatch(first.cursor);
  const third = await ctx.readBatch(second.cursor);

  expect([first.ids.length, second.ids.length, third.ids.length]).toStrictEqual([25, 5, 0]);
  expect(new Set([...first.ids, ...second.ids]).size).toBe(30);
});

test('it holds no more raw mail in a read than its batch limit', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  const body = 'x'.repeat(17 * 1024);

  jmapStore.deliver(ctx.buildMessage('Big one', body, 'big1@x'), '2027-03-09T00:00:01Z');
  jmapStore.deliver(ctx.buildMessage('Big two', body, 'big2@x'), '2027-03-09T00:00:02Z');

  const first = await ctx.readBatch(cursor);

  const firstDownloads = jmapStore.hooks.requests
    .map((request) => request.path)
    .filter((path) => path.startsWith('/jmap/download/'));

  const second = await ctx.readBatch(first.cursor);
  const third = await ctx.readBatch(second.cursor);

  expect([first.ids, second.ids, third.ids]).toStrictEqual([['email-1'], ['email-2'], []]);
  expect(firstDownloads).toStrictEqual(['/jmap/download/acct-1/blob-1/message.eml']);
});

test('it delivers only the mail for its own address when another address shares the inbox', async () => {
  const ctx = setupTest();

  jmapStore.hooks.identities = [
    jmapStore.assistantIdentity,
    { id: 'identity-2', email: 'other@nixie.example.org' },
  ];

  const cursor = await ctx.host.begin();

  jmapStore.deliver(
    ctx.buildMessage('For other', 'Other.', 'o@x', 'other@nixie.example.org'),
    '2027-03-09T00:00:01Z',
  );

  jmapStore.deliver(ctx.buildMessage('For us', 'Ours.', 'u@x'), '2027-03-09T00:00:02Z');

  jmapStore.deliver(
    ctx.buildMessage('For both', 'Both.', 'b@x', `other@nixie.example.org, ${testMailAddress}`),
    '2027-03-09T00:00:03Z',
  );

  jmapStore.deliver(
    ctx.buildMessage('To a list', 'List.', 'l@x', 'list@site.example.org'),
    '2027-03-09T00:00:04Z',
  );

  const batch = await ctx.readBatch(cursor);

  expect(batch.ids).toStrictEqual(['email-2', 'email-3', 'email-4']);
});

test.each([
  ['a call ID that the request did not carry', { callID: 'c9' }],
  ['a method that the request did not call', { method: 'Mailbox/get' }],
])('it answers failed for a reply with %s', async (_name, mismatch) => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.hooks.mismatch = mismatch;

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason: 'Fastmail answered with a reply the adapter cannot read',
  });
});

test('it reads the session again after a reply reports a new session state', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.hooks.sessionState = 'session-2';

  const first = await ctx.readBatch(cursor);

  await ctx.readBatch(first.cursor);

  const sessionReads = jmapStore.hooks.requests.filter(
    (request) => request.path === '/jmap/session',
  );

  expect(sessionReads).toHaveLength(2);
});

test('it answers failed with the retry time of a 503', async () => {
  const ctx = setupTest();

  const cursor = await ctx.host.begin();

  jmapStore.hooks.failFirst.push({ status: 503, retryAfterSeconds: 90 });

  const changes = await ctx.host.readChanges(cursor);

  expect(changes).toStrictEqual({
    kind: 'failed',
    reason: 'Fastmail answered with status 503',
    after: 90_000,
  });
});

test('it throws the retry time of a 429 when the first state read fails', async () => {
  const ctx = setupTest();

  jmapStore.hooks.failFirst.push({ status: 429, retryAfterSeconds: 90 });

  const beginning = ctx.host.begin();

  await expect(beginning).rejects.toMatchObject({ afterMs: 90_000 });
});

test('it sends a mail once when the move to the sent mailbox failed after the submission', async () => {
  const ctx = setupTest();

  const raw = new TextEncoder().encode(
    ctx.buildMessage('Re: Hi', 'Hi.', 'action-1@nixie.example.org'),
  );

  jmapStore.hooks.methodErrors.set('Email/set', 'serverFail');

  const failing = ctx.host.send({ raw });

  await expect(failing).rejects.toThrow('Fastmail refused Email/set: serverFail');

  jmapStore.hooks.methodErrors.delete('Email/set');

  const sent = await ctx.host.send({ raw });

  expect(sent).toStrictEqual({ hostMessageID: 'email-2' });

  expect([jmapStore.readSubmissions(), jmapStore.readSent()]).toStrictEqual([
    ['email-2'],
    [new TextDecoder().decode(raw)],
  ]);
});

test('it submits the draft that an import left once, when the retry finds it already imported', async () => {
  const ctx = setupTest();

  const raw = new TextEncoder().encode(
    ctx.buildMessage('Re: Hi', 'Hi.', 'action-1@nixie.example.org'),
  );

  jmapStore.hooks.methodErrors.set('EmailSubmission/set', 'serverFail');

  const failing = ctx.host.send({ raw });

  await expect(failing).rejects.toThrow('Fastmail refused EmailSubmission/set: serverFail');

  jmapStore.hooks.methodErrors.delete('EmailSubmission/set');

  const sent = await ctx.host.send({ raw });

  expect(sent).toStrictEqual({ hostMessageID: 'email-2' });

  expect([jmapStore.readSubmissions(), jmapStore.readSent()]).toStrictEqual([
    ['email-2'],
    [new TextDecoder().decode(raw)],
  ]);
});

test('it finds a mail whose move to the sent mailbox failed after the submission', async () => {
  const ctx = setupTest();

  const raw = new TextEncoder().encode(
    ctx.buildMessage('Re: Hi', 'Hi.', 'action-1@nixie.example.org'),
  );

  jmapStore.hooks.methodErrors.set('Email/set', 'serverFail');

  await expect(ctx.host.send({ raw })).rejects.toThrow('Fastmail refused Email/set: serverFail');

  const found = await ctx.host.readSentTexts('action-1@nixie.example.org');

  expect(found).toStrictEqual({ hostMessageID: 'email-2' });
});

test('it finds no mail in the drafts that was never submitted', async () => {
  const ctx = setupTest();

  jmapStore.deliver(
    ctx.buildMessage('Draft', 'Draft.', 'action-1@nixie.example.org'),
    '2027-03-09T00:00:01Z',
    'drafts',
  );

  const found = await ctx.host.readSentTexts('action-1@nixie.example.org');

  expect(found).toBeNull();
});

test('it leaves out a mail that only the Bcc of another address delivered to the inbox', async () => {
  const ctx = setupTest();

  jmapStore.hooks.identities = [
    jmapStore.assistantIdentity,
    { id: 'identity-2', email: 'other@nixie.example.org' },
  ];

  const cursor = await ctx.host.begin();

  jmapStore.deliver(
    ctx.withDeliveredTo(
      ctx.buildMessage('Bcc', 'Bcc.', 'b@x', 'list@site.example.org'),
      'other@nixie.example.org',
    ),
    '2027-03-09T00:00:01Z',
  );

  jmapStore.deliver(
    ctx.withDeliveredTo(
      ctx.buildMessage('Ours', 'Ours.', 'u@x', 'list@site.example.org'),
      testMailAddress,
    ),
    '2027-03-09T00:00:02Z',
  );

  const batch = await ctx.readBatch(cursor);

  expect(batch.ids).toStrictEqual(['email-2']);
});

test.each([
  ['a refused import', 'Email/import', 'draft', 'Fastmail did not take the mail: unknown'],
  [
    'a refused submission',
    'EmailSubmission/set',
    'submission',
    'Fastmail did not send the mail: unknown',
  ],
])('it names no server text in the error of %s', async (_name, method, key, reason) => {
  const ctx = setupTest();

  jmapStore.hooks.rawAnswers.set(method, {
    notCreated: { [key]: { type: 'SyntheticServerText' } },
  });

  const sending = ctx.host.send({ raw: new TextEncoder().encode(ctx.buildMessage('Hi', 'Hi.')) });

  await expect(sending).rejects.toThrow(reason);
  await expect(sending).rejects.not.toThrow(ctx.token);
});

test('it finds a sent mail by its exact Message-ID, though a longer ID that holds it is listed first', async () => {
  const ctx = setupTest();

  jmapStore.deliver(
    ctx.buildMessage('Other', 'Other.', 'x-action-1@nixie.example.org'),
    '2027-03-09T00:00:01Z',
    'sent',
  );

  jmapStore.deliver(
    ctx.buildMessage('Ours', 'Ours.', 'action-1@nixie.example.org'),
    '2027-03-09T00:00:02Z',
    'sent',
  );

  const found = await ctx.host.readSentTexts('action-1@nixie.example.org');

  expect(found).toStrictEqual({ hostMessageID: 'email-2' });
});

test('it finds no sent mail when only a longer Message-ID holds the one it asks for', async () => {
  const ctx = setupTest();

  jmapStore.deliver(
    ctx.buildMessage('Other', 'Other.', 'x-action-1@nixie.example.org'),
    '2027-03-09T00:00:01Z',
    'sent',
  );

  const found = await ctx.host.readSentTexts('action-1@nixie.example.org');

  expect(found).toBeNull();
});

test('it keeps a session read after a failure, when an older request fails later', async () => {
  const keyedFetch = makeKeyedFetch('authorization', 'Bearer fm-token-a');
  const lateFailure = Promise.withResolvers<void>();
  let apiCalls = 0;

  const host = buildFastmailMailHost({
    fetch: async (input, init) => {
      if (input === jmapAPIURL) {
        apiCalls += 1;
      }

      if (input === jmapAPIURL && apiCalls === 1) {
        await lateFailure.promise;

        throw new TypeError('fetch failed');
      }

      if (input === jmapAPIURL && apiCalls === 2) {
        throw new TypeError('fetch failed');
      }

      return keyedFetch(input, init);
    },
    sessionURL: jmapSessionURL,
    address: testMailAddress,
    readLimits: { batchBytes: 32 * 1024, readableBytes: 30 * 1024 },
  });

  const lateRead = host.readChanges(null);

  await host.readChanges(null);
  await host.readChanges(null);

  lateFailure.resolve();

  await lateRead;

  await host.readChanges(null);

  expect(
    jmapStore.hooks.requests.filter((request) => request.path === '/jmap/session'),
  ).toHaveLength(2);
});
