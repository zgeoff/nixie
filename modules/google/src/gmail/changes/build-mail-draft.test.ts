import { expect, test } from 'bun:test';
import { Buffer } from 'node:buffer';
import { parseMail } from '@heynixie/mail-text';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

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

test('it writes a draft that reaches nobody, and returns its ID', async () => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', ctx.mail);

  expect(written).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, draftID: expect.any(String) },
  });

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.mail-draft'],
    reaches: [],
    undoable: true,
  });

  expect(ctx.readDrafts()).toMatchObject([{ to: ['sam@example.org'], subject: 'The ladder' }]);
  expect(ctx.mailbox.listSent()).toStrictEqual([]);
});

test.each([
  ['no people', { subject: 'The ladder' }],
  ['no subject', { to: ['sam@example.org'] }],
  [
    'a mail to answer',
    {
      to: ['sam@example.org'],
      subject: 'The ladder',
      messageID: '00000000-0000-4000-8000-000000000001',
    },
  ],
])('it refuses a draft with %s', async (_name, input) => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', { text: 'Is it free?', ...input });

  expect(written.kind).toBe('invalid');
});

test.each([
  ['subject', { subject: '   ' }],
  ['text', { text: '   ' }],
])('it writes a draft whose %s holds only spaces', async (_name, words) => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', { ...ctx.mail, ...words });

  expect(written.kind).toBe('done');
  expect(ctx.readDrafts()).toHaveLength(1);
});

test.each([
  ['an empty', ''],
  ['a null', null],
])('it writes a draft in plain text alone for %s HTML', async (_name, html) => {
  const ctx = await setupTest();
  const written = await ctx.act('google.mail-draft', { ...ctx.mail, html });

  const [draft] = ctx.mailbox.drafts.values();
  const raw = Buffer.from(draft?.raw ?? '').toString('latin1');

  expect(written.kind).toBe('done');
  expect(raw).toContain('text/plain');
  expect(raw).not.toContain('text/html');
});

test('it writes a line break in the subject of a draft as a space, in one header that adds nobody', async () => {
  const ctx = await setupTest();

  const written = await ctx.act('google.mail-draft', {
    ...ctx.mail,
    subject: 'The ladder\nBcc: kim@example.org',
  });

  const [draft] = ctx.mailbox.drafts.values();

  const [head = ''] = Buffer.from(draft?.raw ?? '')
    .toString('latin1')
    .split('\r\n\r\n');

  const lines = head.split(/\r\n|\r|\n/u);

  expect(written.kind).toBe('done');

  expect(lines.filter((line) => /^(?:to|cc|bcc|subject):/iu.test(line))).toStrictEqual([
    'To: sam@example.org',
    'Subject: The ladder Bcc: kim@example.org',
  ]);
});

test('it says on the card of a new draft that a change of the text drops the HTML', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.mail-draft');

  await ctx.act('google.mail-draft', { ...ctx.mail, html: '<p>Is it free?</p>' });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          fields: expect.arrayContaining([
            {
              label: 'If you change the text',
              value:
                'The HTML version of this mail is dropped, and the draft holds your text alone.',
            },
          ]),
        },
      },
    },
  ]);
});

test('it finds a draft whose answer was lost, and writes it once', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.method === 'POST' && request.address === ctx.draftsAddress;

  await ctx.actOverTime('google.mail-draft', ctx.mail);
  await ctx.advance(300_000);

  expect(ctx.listNotices()).toMatchObject([
    { kind: 'done', value: { draftID: expect.any(String) } },
  ]);

  expect(ctx.readDrafts()).toHaveLength(1);
});

test('it asks you about a draft while Google stays silent', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (_request, when) => when === 'before';

  await ctx.actOverTime('google.mail-draft', ctx.mail);

  // The try gives up, the look starts 5 minutes later, and then the look gives up too.
  await ctx.advance(300_000);
  await ctx.advance(300_000);
  await ctx.advance(300_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
});

test('it asks you about a draft that Gmail never took and never showed, after two tries', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) => when === 'before' && request.method === 'POST';

  await ctx.actOverTime('google.mail-draft', ctx.mail);

  // Each of the two tries gives up, and its look comes 5 minutes later.
  await ctx.advance(300_000);
  await ctx.advance(60_000);
  await ctx.advance(60_000);
  await ctx.advance(60_000);
  await ctx.advance(300_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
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

  await ctx.actOverTime('google.mail-draft', ctx.mail);

  // Once for the look, and once for the attempt after it.
  await ctx.advance(300_000);
  await ctx.advance(60_000);

  expect(ctx.listNotices()).toMatchObject([
    { kind: 'done', value: { draftID: expect.any(String) } },
  ]);

  expect(ctx.readDrafts()).toHaveLength(1);
});
