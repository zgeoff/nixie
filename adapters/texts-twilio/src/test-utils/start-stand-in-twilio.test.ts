import { expect, onTestFinished, test } from 'bun:test';
import { startStandInTwilio } from './start-stand-in-twilio.ts';

function setupTest() {
  const twilio = startStandInTwilio({ nowMs: () => Date.UTC(2026, 11, 20, 9, 0, 0, 500) });

  onTestFinished(() => twilio.stop());

  const url = `${twilio.origin}/2010-04-01/Accounts/${twilio.account.accountID}/Messages.json`;
  const key = btoa(`${twilio.account.keyID}:${twilio.account.keySecret}`);

  return { twilio, url, headers: { authorization: `Basic ${key}` } };
}

test('it lists a text that arrived with its times in whole seconds', async () => {
  const ctx = setupTest();

  ctx.twilio.deliver({ from: 'Garden Club', body: 'Hi' });

  const reply = await fetch(ctx.url, { headers: ctx.headers });
  const listed: unknown = await reply.json();

  expect(listed).toStrictEqual({
    messages: [
      {
        sid: `SM${'1'.padStart(32, '0')}`,
        from: 'Garden Club',
        to: '+15550100002',
        body: 'Hi',
        direction: 'inbound',
        status: 'received',
        date_created: 'Sun, 20 Dec 2026 09:00:00 +0000',
        date_sent: 'Sun, 20 Dec 2026 09:00:00 +0000',
      },
    ],
    next_page_uri: null,
  });
});

test('it refuses a request with no key', async () => {
  const ctx = setupTest();

  const reply = await fetch(ctx.url);

  expect({ status: reply.status, requests: ctx.twilio.requests }).toStrictEqual({
    status: 401,
    requests: [],
  });
});
