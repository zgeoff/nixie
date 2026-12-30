import { expect, onTestFinished, test } from 'bun:test';
import { SendRefusedError, sealedSecretMark } from '@heynixie/kernel';
import { createTwilioTexts } from './create-twilio-texts.ts';
import { startStandInTwilio } from './test-utils/start-stand-in-twilio.ts';

function setupTest() {
  const clock = { nowMs: Date.UTC(2026, 11, 20, 9) };
  const twilio = startStandInTwilio({ nowMs: () => clock.nowMs, maxPageSize: 2 });

  onTestFinished(() => twilio.stop());

  const key: { secret: string } = { secret: twilio.account.keySecret };

  const over = new AbortController();

  return {
    clock,
    twilio,
    key,
    over,
    texts: createTwilioTexts({ origin: twilio.origin }),
    out: {
      // As nixie's own network does, it puts the key on the request in place of the sealed secret.
      network: {
        fetch: (url: string, init: RequestInit & { readonly secret?: unknown } = {}) =>
          fetch(url, {
            method: init.method ?? 'GET',
            ...(init.body === undefined || init.body === null ? {} : { body: init.body }),
            ...(init.signal === undefined || init.signal === null ? {} : { signal: init.signal }),
            headers: {
              ...Object.fromEntries(new Headers(init.headers)),
              ...(init.secret === undefined
                ? {}
                : { authorization: `Basic ${btoa(`${twilio.account.keyID}:${key.secret}`)}` }),
            },
          }),
      },
      signal: over.signal,
      secret: { [sealedSecretMark]: true } as const,
      accountID: twilio.account.accountID,
    },
  };
}

test('it sends a text from its own number, and answers with the ID that Twilio gave it', async () => {
  const ctx = setupTest();

  const sent = await ctx.texts.sendText(ctx.out, {
    from: '+15550100002',
    to: '+15550100001',
    body: 'Running 10 minutes late & a bit',
  });

  expect(ctx.twilio.messages).toStrictEqual([
    {
      sid: sent.providerID,
      from: '+15550100002',
      to: '+15550100001',
      body: 'Running 10 minutes late & a bit',
      direction: 'outbound-api',
      createdAtMs: ctx.clock.nowMs,
      sentAtMs: null,
    },
  ]);
});

test('it refuses a text that Twilio answers with a client error, in the words of Twilio', async () => {
  const ctx = setupTest();

  ctx.twilio.answers.sends = 400;

  const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };

  const [sent] = await Promise.allSettled([ctx.texts.sendText(ctx.out, text)]);

  expect(sent).toMatchObject({
    status: 'rejected',
    reason: { name: 'SendRefusedError', message: 'The stand-in refuses each text.' },
  });
});

test.each([429, 503])(
  'it does not say that a text was refused when Twilio answers with %d',
  async (status) => {
    const ctx = setupTest();

    ctx.twilio.answers.sends = status;

    const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };

    const [sent] = await Promise.allSettled([ctx.texts.sendText(ctx.out, text)]);

    const isRefusal = sent.status === 'rejected' && sent.reason instanceof SendRefusedError;

    expect({ status: sent.status, isRefusal }).toStrictEqual({
      status: 'rejected',
      isRefusal: false,
    });
  },
);

test('it gives up on a text that Twilio does not answer once its signal ends', async () => {
  const ctx = setupTest();

  ctx.twilio.answers.sends = 'silent';

  const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };
  const sending = Promise.allSettled([ctx.texts.sendText(ctx.out, text)]);

  ctx.over.abort(new Error('no answer came'));

  const [sent] = await sending;

  expect(sent.status).toBe('rejected');
});

test('it lists each text that arrived at or after a time, oldest first, over every page', async () => {
  const ctx = setupTest();
  const sinceMs = ctx.clock.nowMs;

  for (const second of [-1, 0, 1, 2, 3]) {
    ctx.twilio.deliver({
      from: '+15550100001',
      body: `Text ${String(second)}`,
      createdAtMs: sinceMs + second * 1000,
    });
  }

  await ctx.texts.sendText(ctx.out, { from: '+15550100002', to: '+15550100001', body: 'Mine' });

  const listed = await ctx.texts.listArrived(ctx.out, { number: '+15550100002', sinceMs });

  expect({
    pages: ctx.twilio.requests.filter((request) => request.startsWith('GET')).length,
    bodies: listed.map((text) => text.body),
    first: listed[0],
  }).toStrictEqual({
    pages: 3,
    bodies: ['Text 0', 'Text 1', 'Text 2', 'Text 3'],
    first: {
      providerID: ctx.twilio.messages[1]?.sid ?? '',
      from: '+15550100001',
      body: 'Text 0',
      receivedAtMs: sinceMs,
      precisionMs: 1000,
    },
  });
});

test('it reads on past pages of old texts that the carrier sent on late', async () => {
  const ctx = setupTest();
  const sinceMs = ctx.clock.nowMs;

  for (const count of [1, 2, 3, 4]) {
    ctx.twilio.deliver({
      from: '+15550100001',
      body: `Old ${String(count)}`,
      createdAtMs: sinceMs - 7_200_000,
      sentAtMs: sinceMs + 7_200_000,
    });
  }

  ctx.twilio.deliver({ from: '+15550100001', body: 'New', createdAtMs: sinceMs + 1000 });

  const listed = await ctx.texts.listArrived(ctx.out, { number: '+15550100002', sinceMs });

  expect({
    pages: ctx.twilio.requests.length,
    bodies: listed.map((text) => text.body),
  }).toStrictEqual({ pages: 3, bodies: ['New'] });
});

test('it stops at a page that was sent wholly before the time it wants', async () => {
  const ctx = setupTest();
  const sinceMs = ctx.clock.nowMs;

  for (const count of [1, 2, 3, 4, 5, 6]) {
    ctx.twilio.deliver({
      from: '+15550100001',
      body: 'Old',
      createdAtMs: sinceMs - count * 1000,
    });
  }

  const listed = await ctx.texts.listArrived(ctx.out, { number: '+15550100002', sinceMs });

  expect({ requests: ctx.twilio.requests, listed }).toStrictEqual({
    requests: ['GET ?To=%2B15550100002&PageSize=100&DateSent%3E%3D=2026-12-20'],
    listed: [],
  });
});

test('it finds the texts with the same words to the same number since a time, a queued one too', async () => {
  const ctx = setupTest();
  const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };

  await ctx.texts.sendText(ctx.out, text);

  ctx.clock.nowMs += 60_000;

  const found = await ctx.texts.sendText(ctx.out, text);

  await ctx.texts.sendText(ctx.out, { ...text, body: 'Other' });
  await ctx.texts.sendText(ctx.out, { ...text, to: '+15550100003' });

  const read = await ctx.texts.readSentTexts(ctx.out, text, ctx.clock.nowMs);

  expect(read).toStrictEqual([{ providerID: found.providerID, createdAtMs: ctx.clock.nowMs }]);
});

test('it finds a text stamped with the whole second that the time lies in', async () => {
  const ctx = setupTest();
  const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };

  const sent = await ctx.texts.sendText(ctx.out, text);
  const read = await ctx.texts.readSentTexts(ctx.out, text, ctx.clock.nowMs + 500);

  expect(read).toStrictEqual([{ providerID: sent.providerID, createdAtMs: ctx.clock.nowMs }]);
});

test('it fails to list texts with a wrong key', async () => {
  const ctx = setupTest();

  ctx.key.secret = 'wrong';

  const listing = ctx.texts.listArrived(ctx.out, { number: '+15550100002', sinceMs: 0 });

  await expect(listing).rejects.toThrow('Twilio answered 401 to a list of messages');
});

test.each([
  ['another host', '//elsewhere.example/2010-04-01/Accounts/AC1/Messages.json?Page=1'],
  ['another account', '/2010-04-01/Accounts/AC2/Messages.json?Page=1'],
  ['a path that climbs out', 'Messages.json/../../AC2/Messages.json?Page=1'],
])('it follows no next page at %s', async (_name, next) => {
  const ctx = setupTest();
  const asked: string[] = [];

  const out = {
    ...ctx.out,
    network: {
      fetch: (url: string) => {
        asked.push(url);

        return Promise.resolve(Response.json({ messages: [], next_page_uri: next }));
      },
    },
  };

  const listing = ctx.texts.listArrived(out, { number: '+15550100002', sinceMs: 0 });

  await expect(listing).rejects.toThrow('not of the same list');

  expect(asked).toStrictEqual([expect.stringContaining('/Messages.json?')]);
});

test('it reads a text whose words Twilio leaves out as an empty one', async () => {
  const ctx = setupTest();

  const message = {
    sid: 'SM1',
    from: 'Garden Club',
    body: null,
    direction: 'inbound',
    date_sent: null,
    date_created: 'Sun, 20 Dec 2026 09:00:00 +0000',
  };

  const out = {
    ...ctx.out,
    network: {
      fetch: () => Promise.resolve(Response.json({ messages: [message], next_page_uri: null })),
    },
  };

  const listed = await ctx.texts.listArrived(out, { number: '+15550100002', sinceMs: 0 });

  expect(listed).toStrictEqual([
    {
      providerID: 'SM1',
      from: 'Garden Club',
      body: '',
      receivedAtMs: Date.UTC(2026, 11, 20, 9),
      precisionMs: 1000,
    },
  ]);
});

test('it takes a text that Twilio gives no time for as none that it sent since a time', async () => {
  const ctx = setupTest();

  const message = {
    sid: 'SM1',
    from: '+15550100002',
    body: 'Hi',
    direction: 'outbound-api',
    date_sent: null,
    date_created: null,
  };

  const out = {
    ...ctx.out,
    network: {
      fetch: () => Promise.resolve(Response.json({ messages: [message], next_page_uri: null })),
    },
  };

  const text = { from: '+15550100002', to: '+15550100001', body: 'Hi' };

  const found = await ctx.texts.readSentTexts(out, text, ctx.clock.nowMs);

  expect(found).toStrictEqual([]);
});

test('it binds the key to the account at Twilio', () => {
  const ctx = setupTest();
  const accountID = ctx.twilio.account.accountID;
  const sites = ctx.texts.placeKey({ accountID, keyID: 'SK1' });

  expect(sites).toStrictEqual({
    origins: [ctx.twilio.origin],
    paths: [`/2010-04-01/Accounts/${accountID}/`],
    methods: ['GET', 'POST'],
    placement: { kind: 'basic', user: 'SK1' },
  });
});
