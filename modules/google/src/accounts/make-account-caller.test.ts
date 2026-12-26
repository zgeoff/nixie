import { expect, test } from 'bun:test';
import { SendRefusedError, sealedSecretMark } from '@heynixie/kernel';
import { SecretRefusedError } from '@heynixie/secrets';
import { DAY_MS } from '../constants.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';
import type { GoogleRequest } from '../wire/call-google.ts';
import { makeAccountCaller } from './make-account-caller.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robin = { subject: '1001', address: 'robin@library.example' };

  const accountID = await host.connect(robin);

  const sent: unknown[] = [];
  const answer: { give: () => Response } = { give: () => Response.json({ id: 'evt-1' }) };

  const lastWorkedAtMs = new Map<string, number>();

  const callAccount = makeAccountCaller({
    signIns: { seal: () => ({ [sealedSecretMark]: true }) },
    memory: { lastWorkedAtMs, refused: new Map() },
  });

  return {
    ...host,
    robin,
    accountID,
    sent,
    answer,
    lastWorkedAtMs,
    call: (request: GoogleRequest) =>
      callAccount(
        {
          read: (work) => host.getHost().read(host.getFeature().feature, work),
          network: {
            fetch: (url, init = {}) => {
              sent.push({ url, method: init.method, headers: init.headers, body: init.body });

              return Promise.try(answer.give);
            },
          },
          signal: new AbortController().signal,
        },
        accountID,
        request,
      ),
  };
}

test('it sends the query, the method and the JSON of a request, and notes that the account worked', async () => {
  const ctx = await setupTest();

  const reply = await ctx.call({
    url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-1',
    method: 'PATCH',
    query: { sendUpdates: 'none', fields: ['id', 'summary'] },
    headers: { 'if-match': 'tag-1' },
    json: { summary: 'Prune the pears' },
  });

  expect(reply).toMatchObject({ kind: 'ok', body: { id: 'evt-1' } });

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events/evt-1?sendUpdates=none&fields=id&fields=summary',
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'if-match': 'tag-1' },
      body: '{"summary":"Prune the pears"}',
    },
  ]);

  expect([...ctx.lastWorkedAtMs]).toStrictEqual([
    [ctx.accountID, Date.parse('2027-03-01T09:00:00Z')],
  ]);
});

test('it sends nothing for an account that is off or that you forgot', async () => {
  const ctx = await setupTest();

  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  await expect(ctx.call({ url: 'https://www.googleapis.com/drive/v3/files' })).rejects.toThrow(
    new SendRefusedError('This Google account is turned off in nixie.', { changed: 'nothing' }),
  );

  await ctx.act('google.forget-account', { accountID: ctx.accountID });

  await expect(ctx.call({ url: 'https://www.googleapis.com/drive/v3/files' })).rejects.toThrow(
    new SendRefusedError('This Google account is no longer connected to nixie.', {
      changed: 'nothing',
    }),
  );

  expect(ctx.sent).toStrictEqual([]);
});

test('it says that only a new sign-in helps, and sends nothing, once Google ended the sign-in', async () => {
  const ctx = await setupTest();

  ctx.google.endGrants(ctx.robin.address);

  await ctx.advance(DAY_MS);

  const reply = await ctx.call({ url: 'https://www.googleapis.com/drive/v3/files' });

  expect(reply).toStrictEqual({ kind: 'ended' });
  expect(ctx.sent).toStrictEqual([]);
});

test('it hears from the sign-in itself that Google just ended it', async () => {
  const ctx = await setupTest();

  ctx.answer.give = () => {
    throw new SecretRefusedError('Google ended the sign-in', { why: 'ended' });
  };

  const reply = await ctx.call({ url: 'https://www.googleapis.com/drive/v3/files' });

  expect(reply).toStrictEqual({ kind: 'ended' });
  expect([...ctx.lastWorkedAtMs]).toStrictEqual([]);
});

test('it passes on any other refusal of the sign-in, which can clear', async () => {
  const ctx = await setupTest();

  const refusal = new SecretRefusedError('no new token came', {
    why: 'renewal-failed',
    canClear: true,
  });

  ctx.answer.give = () => {
    throw refusal;
  };

  await expect(ctx.call({ url: 'https://www.googleapis.com/drive/v3/files' })).rejects.toBe(
    refusal,
  );
});
