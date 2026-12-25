import { expect, test } from 'bun:test';
import { createStandInGmail } from './create-stand-in-gmail.ts';

function setupTest() {
  const gmail = createStandInGmail();

  return {
    gmail,
    mailbox: gmail.open('robin@library.example'),
    ask: async (line: string, query = '', json: object = {}) => {
      const [method = '', path = ''] = line.split(' ');

      const found = gmail.answer({
        method,
        address: `https://gmail.googleapis.com/gmail/v1/users/me/${path}`,
        query: new URLSearchParams(query),
        headers: new Headers(),
        body: JSON.stringify(json),
        account: 'robin@library.example',
      });

      const reply = await found?.answer();

      return { status: reply?.status, body: await reply?.json() };
    },
  };
}

test('it keeps a sent mail, and finds it by its Message-ID', async () => {
  const ctx = setupTest();
  const raw = Buffer.from('Message-ID: <pear@library.example>\r\nSubject: Pears\r\n\r\nHello.');

  await ctx.ask('POST messages/send', '', { raw: raw.toString('base64url'), threadId: 't-9' });

  const listed = await ctx.ask('GET messages', 'q=rfc822msgid:pear@library.example');

  expect(listed.body).toStrictEqual({ messages: [{ id: '18c1', threadId: 't-9' }] });
  expect(ctx.mailbox.listSent()).toHaveLength(1);
});

test('it lists what came since a place in the history, over pages, and answers 404 for one it dropped', async () => {
  const ctx = setupTest();

  ctx.gmail.settings.mostOnPage = 1;

  ctx.mailbox.deliver();
  ctx.mailbox.deliver();

  const first = await ctx.ask('GET history', 'startHistoryId=100');
  const second = await ctx.ask('GET history', 'startHistoryId=100&pageToken=1');

  ctx.mailbox.dropHistory();

  const dropped = await ctx.ask('GET history', 'startHistoryId=100');

  expect(first.body).toStrictEqual({
    history: [{ id: '101', messagesAdded: [{ message: { id: '18c1', threadId: 't-18c1' } }] }],
    historyId: '102',
    nextPageToken: '1',
  });

  expect(second.body).toStrictEqual({
    history: [{ id: '102', messagesAdded: [{ message: { id: '18c2', threadId: 't-18c2' } }] }],
    historyId: '102',
  });

  expect(dropped.status).toBe(404);
});
