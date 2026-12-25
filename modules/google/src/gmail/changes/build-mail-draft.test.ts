import { expect, test } from 'bun:test';
import { parseMail } from '@heynixie/mail-text';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect({ subject: '1001', address: 'robin@library.example' });

  const mailbox = host.google.gmail.open('robin@library.example');

  return {
    ...host,
    accountID,
    mailbox,
    draftsAddress: 'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
    mail: { to: ['Sam@example.org'], subject: 'The ladder', text: 'Is it free?' },
    readDrafts: () => [...mailbox.drafts.values()].map((draft) => parseMail(draft.raw)),
  };
}

test('it writes a draft that reaches nobody, and opens it by its ID', async () => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', ctx.mail);

  expect(written).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, draftID: expect.any(String) },
  });

  expect(ctx.readDrafts()).toMatchObject([{ to: ['sam@example.org'], subject: 'The ladder' }]);
  expect(ctx.mailbox.listSent()).toStrictEqual([]);
});

test.each([
  ['no people', { subject: 'The ladder' }],
  ['a new mail that answers one', { to: ['sam@example.org'], messageID: 'b8f0c1d2' }],
  ['the others of no mail', { to: ['sam@example.org'], subject: 'A', replyAll: true }],
])('it refuses a draft with %s', async (_name, input) => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', { text: 'Is it free?', ...input });

  expect(written.kind).toBe('invalid');
});

test('it finds a draft whose answer was lost, and writes it once', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.method === 'POST' && request.address === ctx.draftsAddress;

  const written = await ctx.actOverTime('google.mail-draft', ctx.mail);

  expect(written.result.kind).toBe('done');
  expect(ctx.readDrafts()).toHaveLength(1);
});

test('it writes a draft again that Google never heard of', async () => {
  const ctx = await setupTest();

  const silence = { isOver: false };

  ctx.google.hooks.isSilent = (request, when) =>
    !silence.isOver && when === 'before' && request.method === 'POST';

  // Google hears again once nixie looks.
  ctx.google.hooks.onRequest = (request) => {
    silence.isOver ||= request.method === 'GET';

    return Promise.resolve();
  };

  const written = await ctx.actOverTime('google.mail-draft', ctx.mail);

  expect(written.result.kind).toBe('done');
  expect(ctx.readDrafts()).toHaveLength(1);
});
