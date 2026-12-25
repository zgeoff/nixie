import { expect, onTestFinished, test } from 'bun:test';
import { PlaceRefusedError, sealedSecretMark } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFastmailHost } from './create-fastmail-host.ts';
import { startStandInFastmail } from './test-utils/start-stand-in-fastmail.ts';
import type { FastmailOptions, Outside } from './types.ts';

function setupTest(options: Partial<FastmailOptions> = {}) {
  const fastmail = startStandInFastmail({ nowMs: () => Date.parse('2027-01-01T00:00:00Z') });

  onTestFinished(() => fastmail.stop());

  const host = createFastmailHost({
    nowMs: () => Date.parse('2027-01-01T00:00:00Z'),
    sessionURL: `${fastmail.origin}/jmap/session`,
    ...options,
  });

  const state = { token: fastmail.token };

  const ending = new AbortController();

  const out: Outside = {
    network: {
      fetch: (url, init) => {
        const { secret: _secret, maxBytes: _maxBytes, headers, ...rest } = init ?? {};

        // As the real network, it goes only to a place that was named to it.
        if (new URL(url).origin !== fastmail.origin) {
          return Promise.reject(new PlaceRefusedError(new URL(url).origin, 'no rule judged it'));
        }

        return fetch(url, {
          ...rest,
          headers: {
            ...Object.fromEntries(new Headers(headers)),
            authorization: `Bearer ${state.token}`,
          },
        });
      },
    },
    signal: ending.signal,
    secret: { [sealedSecretMark]: true },
    address: fastmail.address,
  };

  return {
    fastmail,
    host,
    state,
    out,
    ending,
    buildRaw: (subject: string, headers: readonly string[] = []) =>
      [
        'From: Sam <sam@example.org>',
        `Subject: ${subject}`,
        `Message-ID: <${subject.toLowerCase()}@example.org>`,
        ...headers,
        '',
        `The words of ${subject}.`,
      ].join('\r\n'),
    buildOutgoing: (isRepeat: boolean) => ({
      raw: new TextEncoder().encode(
        'Message-ID: <asked@mail.example>\r\nSubject: Saturday\r\n\r\nDoes 10 suit you?',
      ),
      messageID: 'asked@mail.example',
      isRepeat,
    }),

    // Reads until nothing more waits, and gives the subjects of each read.
    readAll: async (cursor: Parameters<typeof host.readChanges>[1]) => {
      const reads: string[][] = [];
      let next = cursor;
      let hasMore = true;

      while (hasMore) {
        const changes = await host.readChanges(out, next);

        reads.push(
          changes.mails.map(
            (mail) =>
              /Subject: (?<words>.*)/u.exec(new TextDecoder().decode(mail.raw))?.groups?.[
                'words'
              ] ?? '',
          ),
        );

        next = changes.cursor;
        hasMore = changes.hasMore;
      }

      return { reads: reads.filter((read) => read.length > 0), cursor: next };
    },
  };
}

test('it reads the mail that came to the inbox after the cursor, oldest first, and no other', async () => {
  const ctx = setupTest();

  ctx.fastmail.deliver(ctx.buildRaw('Before'));

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.deliver(ctx.buildRaw('Second'), { receivedAtMs: 20_000 });
  ctx.fastmail.deliver(ctx.buildRaw('First'), { receivedAtMs: 10_000 });
  ctx.fastmail.deliver(ctx.buildRaw('Junk'), { place: 'junk' });

  const read = await ctx.readAll(begun);
  const again = await ctx.readAll(read.cursor);

  expect({ read: read.reads, again: again.reads }).toStrictEqual({
    read: [['First', 'Second']],
    again: [],
  });
});

test('it hands over the bytes and the time of a mail as Fastmail holds them', async () => {
  const ctx = setupTest();

  const begun = await ctx.host.begin(ctx.out);

  const raw = ctx.buildRaw('Hello');

  ctx.fastmail.deliver(raw, { receivedAtMs: 10_500 });

  const changes = await ctx.host.readChanges(ctx.out, begun);

  expect(changes.mails).toStrictEqual([
    { hostID: 'M1', receivedAtMs: 10_000, raw: new TextEncoder().encode(raw) },
  ]);
});

test('it asks only for the session and the changes when nothing is new', async () => {
  const ctx = setupTest();

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.requests.length = 0;

  const changes = await ctx.host.readChanges(ctx.out, begun);

  expect({ changes, requests: ctx.fastmail.requests }).toStrictEqual({
    changes: { cursor: begun, mails: [], hasMore: false },
    requests: ['GET session', 'Email/changes'],
  });
});

test('it reads a mail once that moved from junk to the inbox', async () => {
  const ctx = setupTest();
  const mail = ctx.fastmail.deliver(ctx.buildRaw('Rescued'), { place: 'junk' });

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.move(mail, 'inbox');

  const read = await ctx.readAll(begun);

  expect(read.reads).toStrictEqual([['Rescued']]);
});

test('it hands over at most 25 mails in a read, and the rest in the reads after it', async () => {
  const ctx = setupTest();

  const begun = await ctx.host.begin(ctx.out);

  for (const number of Array.from({ length: 60 }).keys()) {
    ctx.fastmail.deliver(ctx.buildRaw(`Mail-${String(number)}`), { receivedAtMs: number * 1000 });
  }

  const read = await ctx.readAll(begun);

  expect({
    sizes: read.reads.map((mails) => mails.length),
    different: new Set(read.reads.flat()).size,
  }).toStrictEqual({ sizes: [25, 25, 10], different: 60 });
});

test('it holds no more raw mail in a read than its limit', async () => {
  const ctx = setupTest({ limits: { batchBytes: 250, readableBytes: 1000 } });

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.deliver(ctx.buildRaw('One'), { receivedAtMs: 1000 });
  ctx.fastmail.deliver(ctx.buildRaw('Two'), { receivedAtMs: 2000 });
  ctx.fastmail.deliver(ctx.buildRaw('Three'), { receivedAtMs: 3000 });

  const read = await ctx.readAll(begun);

  expect(read.reads).toStrictEqual([['One', 'Two'], ['Three']]);
});

test('it hands over the sender and the subject alone of a mail over the size that it reads', async () => {
  const ctx = setupTest({ limits: { batchBytes: 1000, readableBytes: 200 } });

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.deliver(`${ctx.buildRaw('Huge')}${'x'.repeat(500)}`);

  const changes = await ctx.host.readChanges(ctx.out, begun);

  const raw = new TextDecoder().decode(changes.mails[0]?.raw);

  expect(raw).toMatch(/^Message-ID: <huge@example\.org>\r\nFrom: sam@example\.org\r\n/u);
});

test('it scans the whole inbox when Fastmail forgot the changes, though it cuts each page down', async () => {
  const ctx = setupTest();

  const begun = await ctx.host.begin(ctx.out);

  for (const number of Array.from({ length: 7 }).keys()) {
    ctx.fastmail.deliver(ctx.buildRaw(`Mail-${String(number)}`), { receivedAtMs: number * 1000 });
  }

  ctx.fastmail.forgetChanges();

  ctx.fastmail.behaviour.pageLimit = 3;

  const read = await ctx.readAll(begun);

  ctx.fastmail.deliver(ctx.buildRaw('Later'));

  const later = await ctx.readAll(read.cursor);

  expect({ read: read.reads.flat(), later: later.reads }).toStrictEqual({
    read: ['Mail-0', 'Mail-1', 'Mail-2', 'Mail-3', 'Mail-4', 'Mail-5', 'Mail-6'],
    later: [['Later']],
  });
});

test('it starts the scan again when the mail that it stopped at is gone', async () => {
  const ctx = setupTest();
  const first = ctx.fastmail.deliver(ctx.buildRaw('One'), { receivedAtMs: 1000 });

  ctx.fastmail.deliver(ctx.buildRaw('Two'), { receivedAtMs: 2000 });

  ctx.fastmail.behaviour.pageLimit = 1;

  // A cursor that this adapter can't read starts a scan too.
  const started = await ctx.host.readChanges(ctx.out, null);

  ctx.fastmail.remove(first);

  const read = await ctx.readAll(started.cursor);

  expect(read.reads).toStrictEqual([['Two']]);
});

test('it leaves out the mail of another address that shares the inbox', async () => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.otherAddresses.push('you@mail.example');

  const begun = await ctx.host.begin(ctx.out);

  ctx.fastmail.deliver(ctx.buildRaw('Yours', ['To: you@mail.example']));
  ctx.fastmail.deliver(ctx.buildRaw('Blind', ['X-Delivered-To: nixie@mail.example']));

  const read = await ctx.readAll(begun);

  expect(read.reads).toStrictEqual([['Blind']]);
});

test('it refuses a wrong token, in words that name no token', async () => {
  const ctx = setupTest();

  ctx.state.token = 'quartz-quartz-quartz';

  const failed = await ctx.host.begin(ctx.out).catch((error: unknown) => error);

  expect(failed).toMatchObject({
    message: 'Fastmail refused the token (status 401)',
    canClear: false,
  });
});

test.each([
  [403, '120'],
  [404, '120'],
  [429, '120'],
  [500, '120'],
  [503, 'Fri, 01 Jan 2027 00:02:00 GMT'],
])('it says how long Fastmail asks to be left alone on a status %i', async (status, retryAfter) => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.refusals.push({ status, retryAfter });

  const failed = await ctx.host.begin(ctx.out).catch((error: unknown) => error);

  expect(failed).toMatchObject({ retryAfterMs: 120_000 });
});

test('it passes on that the network refused a regional host', async () => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.names.api = 'https://ams.api.fastmail.com';

  const failed = await ctx.host.begin(ctx.out).catch((error: unknown) => error);

  expect(failed).toBeInstanceOf(PlaceRefusedError);
  expect(failed).toHaveProperty('place', 'https://ams.api.fastmail.com');
});

test('it sends a mail, files it as sent, and finds it again by its Message-ID', async () => {
  const ctx = setupTest();

  const sent = await ctx.host.send(ctx.out, ctx.buildOutgoing(false));
  const found = await ctx.host.readSent(ctx.out, 'asked@mail.example');

  expect({
    sent,
    found,
    submissions: ctx.fastmail.submissions,
    places: ctx.fastmail.mails.map((mail) => mail.place),
  }).toStrictEqual({
    sent: { hostID: 'M1' },
    found: { hostID: 'M1' },
    submissions: ['M1'],
    places: ['sent'],
  });
});

test.each(['taken-in-silence', 'taken-unfiled'] as const)(
  'it sends a mail once when a repeat follows a try that ended %s',
  async (sends) => {
    const ctx = setupTest();

    ctx.fastmail.behaviour.sends = sends;

    const first = toSettledResult(ctx.host.send(ctx.out, ctx.buildOutgoing(false)));

    await waitFor(() => {
      expect(ctx.fastmail.submissions).toHaveLength(1);
    });

    ctx.ending.abort();

    await first;

    const again = await ctx.host.send(
      { ...ctx.out, signal: new AbortController().signal },
      ctx.buildOutgoing(true),
    );

    expect({ again, submissions: ctx.fastmail.submissions }).toStrictEqual({
      again: { hostID: 'M1' },
      submissions: ['M1'],
    });
  },
);

test('it takes up the draft that a refused try left', async () => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.methodErrors.set('EmailSubmission/set', 'rateLimit');

  const refused = await ctx.host
    .send(ctx.out, ctx.buildOutgoing(false))
    .catch((error: unknown) => error);

  ctx.fastmail.behaviour.methodErrors.clear();

  await ctx.host.send(ctx.out, ctx.buildOutgoing(true));

  expect({
    refused,
    held: ctx.fastmail.mails.length,
    submissions: ctx.fastmail.submissions,
  }).toMatchObject({
    refused: { name: 'JMAPError', canClear: true },
    held: 1,
    submissions: ['M1'],
  });
});

test('it finds a mail that Fastmail took and did not file, and none that it never took', async () => {
  const ctx = setupTest();

  ctx.fastmail.deliver('Message-ID: <never@mail.example>\r\n\r\nA draft', { place: 'drafts' });

  ctx.fastmail.behaviour.sends = 'taken-unfiled';

  await ctx.host.send(ctx.out, ctx.buildOutgoing(false));

  const taken = await ctx.host.readSent(ctx.out, 'asked@mail.example');
  const never = await ctx.host.readSent(ctx.out, 'never@mail.example');

  expect({ taken, never }).toStrictEqual({ taken: { hostID: 'M2' }, never: null });
});

test('it takes no longer Message-ID for the one that it looks for', async () => {
  const ctx = setupTest();

  ctx.fastmail.deliver('Message-ID: <unasked@mail.example.org>\r\n\r\nOther', { place: 'sent' });

  const found = await ctx.host.readSent(ctx.out, 'asked@mail.example');

  expect(found).toBeNull();
});

test('it says that nothing went when Fastmail fails before the mail is handed over', async () => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.refusals.push({ status: 500, retryAfter: '120' });

  const failed = await ctx.host
    .send(ctx.out, ctx.buildOutgoing(false))
    .catch((error: unknown) => error);

  expect(failed).toMatchObject({
    name: 'SendRefusedError',
    canClear: true,
    retryAfterMs: 120_000,
  });
});

test('it leaves open whether the mail went when Fastmail fails as the mail is handed over', async () => {
  const ctx = setupTest();

  ctx.fastmail.behaviour.methodErrors.set('EmailSubmission/set', 'serverPartialFail');

  const failed = await ctx.host
    .send(ctx.out, ctx.buildOutgoing(false))
    .catch((error: unknown) => error);

  expect(failed).toMatchObject({ name: 'Error' });
});

test('it refuses to send from an address that the account does not have', async () => {
  const ctx = setupTest();

  const failed = await ctx.host
    .send({ ...ctx.out, address: 'other@mail.example' }, ctx.buildOutgoing(false))
    .catch((error: unknown) => error);

  expect({ failed, held: ctx.fastmail.mails }).toMatchObject({
    failed: {
      message: 'the Fastmail account has no identity for the assistant address',
      canClear: false,
    },
    held: [],
  });
});
