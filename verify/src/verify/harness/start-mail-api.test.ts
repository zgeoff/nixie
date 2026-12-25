import { expect, onTestFinished, test } from 'bun:test';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import invariant from 'tiny-invariant';
import { startMailAPI } from './start-mail-api.ts';

function setupTest() {
  const api = startMailAPI(() => 0);

  onTestFinished(api.stop);

  // a request of nixie, with the stand-in's address in place of the origin that it names
  const ask = (address: string, body?: string | Uint8Array<ArrayBuffer>) => {
    const url = new URL(address);

    const standIn = api.standIns[url.origin];

    invariant(standIn !== undefined, `nothing stands in for ${url.origin}`);

    return fetch(new URL(url.pathname, standIn), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${api.read().token}` },
      ...(body === undefined ? {} : { body }),
    });
  };

  const call = (method: string, args: Record<string, unknown>) =>
    ask(
      'https://api.fastmail.com/jmap/api/',
      JSON.stringify({ methodCalls: [[method, args, 'call']] }),
    );

  return {
    api,
    ask,

    // files a first mail as a draft, and submits it
    sendMail: async (raw: Uint8Array<ArrayBuffer>) => {
      await ask('https://api.fastmail.com/jmap/upload/u-1/', raw);

      await call('Email/import', {
        emails: {
          draft: { blobId: 'B1', mailboxIds: { drafts: true }, keywords: { $draft: true } },
        },
      });

      await call('EmailSubmission/set', {
        create: { submission: { identityId: 'identity-1', emailId: 'M1' } },
        onSuccessUpdateEmail: {
          '#submission': {
            'mailboxIds/drafts': null,
            'mailboxIds/sent': true,
            'keywords/$draft': null,
          },
        },
      });
    },
    readMail: async (id: string) => {
      const answer = await ask(
        `https://www.fastmailusercontent.com/jmap/download/u-1/blob-${id}/message.eml`,
      );

      return answer.text();
    },
  };
}

test('it answers for the origins of the real service, and names them', async () => {
  const ctx = setupTest();

  const answer = await ctx.ask('https://api.fastmail.com/jmap/session');
  const session: unknown = await answer.json();

  expect(session).toMatchObject({
    apiUrl: 'https://api.fastmail.com/jmap/api/',
    downloadUrl: expect.stringMatching(/^https:\/\/www\.fastmailusercontent\.com\//u),
  });
});

test('it brings an answer to the newest mail that nixie sent, and tells how often that mail went', async () => {
  const ctx = setupTest();

  const sent = buildRawMail({
    messageID: 'first@mail.example',
    to: 'sam@example.org',
    subject: 'Saturday',
    text: 'Does 10 suit you?',
  });

  await ctx.sendMail(Uint8Array.from(sent));

  ctx.api.deliver({ from: 'sam@example.org', subject: 'Re: Saturday', text: 'Yes', reply: true });

  const answer = await ctx.readMail('M2');

  expect({
    sent: ctx.api.read().sent,
    answers: answer.includes('In-Reply-To: <first@mail.example>'),
  }).toStrictEqual({
    sent: [
      {
        messageID: 'first@mail.example',
        to: ['sam@example.org'],
        subject: 'Saturday',
        text: 'Does 10 suit you?',
        deliveries: 1,
      },
    ],
    answers: true,
  });
});

test('it refuses to answer a mail when nixie has sent none', () => {
  const ctx = setupTest();

  expect(() =>
    ctx.api.deliver({ from: 'sam@example.org', subject: 'Re: Saturday', reply: true }),
  ).toThrow('nixie has sent no mail to answer');
});

test('it holds no mail after a reset', async () => {
  const ctx = setupTest();

  await ctx.sendMail(Uint8Array.from(buildRawMail()));

  ctx.api.reset();

  expect(ctx.api.read().sent).toStrictEqual([]);
});
