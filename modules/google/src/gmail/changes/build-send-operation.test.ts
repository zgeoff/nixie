import { expect, test } from 'bun:test';
import { Buffer } from 'node:buffer';
import type { SubjectRef } from '@heynixie/kernel';
import { parseMail, parseMailHeaders } from '@heynixie/mail-text';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

  const mailbox = host.google.gmail.open('robin@library.example');
  const message = z.object({ messageID: z.string() });
  const found = z.object({ messages: z.array(message) });
  const draft = z.object({ draftID: z.string() });

  // Finds the newest mail, and gives nixie's ID of it.
  const takeInSent = async () => {
    const result = await host.act('google.mail-search', { query: 'ladder', limit: 1 });

    invariant(result.kind === 'done', `the search ended ${result.kind}`);

    return found.parse(result.value).messages[0]?.messageID ?? '';
  };

  return {
    ...host,
    takeInSent,
    forgetLocal: async (subject: SubjectRef) => {
      const forgotten = await host.act('kernel.forget', { subject });

      invariant(forgotten.kind === 'done', 'the local item was forgotten');

      const state = await host
        .getHost()
        .read(host.getFeature().feature, (tx) => tx.readSubjectState(subject));

      invariant(state === 'erased', 'the original is gone before the send resumes');
    },
    accountID,
    mailbox,
    sendAddress: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    mail: { to: ['sam@example.org'], subject: 'The ladder', text: 'Is it free on Saturday?' },

    // Delivers a mail, finds it, and gives nixie's ID of it.
    takeIn: (seed: Parameters<typeof mailbox.deliver>[0] = {}) => {
      mailbox.deliver(seed);

      return takeInSent();
    },
    writeDraft: async (input: object) => {
      const result = await host.act('google.mail-draft', input);

      invariant(result.kind === 'done', `the draft ended ${JSON.stringify(result)}`);

      return draft.parse(result.value).draftID;
    },

    // The lines of each mail that went which say whom it goes to and what it is about.
    listSentHeaders: () =>
      mailbox.listSent().map((sent) => {
        const [head = ''] = Buffer.from(sent.raw).toString('latin1').split('\r\n\r\n');

        return head.split(/\r\n|\r|\n/u).filter((line) => /^(?:to|cc|bcc|subject):/iu.test(line));
      }),

    // The mails that went, with every address and the words.
    readSent: () =>
      mailbox.listSent().map((sent) => {
        const mail = parseMail(sent.raw);
        const headers = parseMailHeaders(sent.raw);

        return {
          threadID: sent.threadID,
          to: mail.to,
          cc: mail.cc,
          bcc: headers.get('bcc') ?? [],
          subject: mail.subject,
          text: mail.text.trim(),
          messageID: headers.get('message-id')?.[0],
          references: headers.get('references')?.[0],
        };
      }),
  };
}

test('it sends a mail to everyone it names, in one form of each address', async () => {
  const ctx = await setupTest();

  const sent = await ctx.actInHome('google.mail-send', {
    ...ctx.mail,
    to: ['Sam@Example.org'],
    cc: ['desk@library.example'],
    bcc: ['shelf@library.example'],
  });

  expect(sent).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      messageID: expect.any(String),
      threadID: expect.any(String),
      replyTriggerID: expect.any(String),
      replyWakesUntilMs: ctx.clock.now() + 7 * 24 * 60 * 60_000,
    },
  });

  expect(ctx.readSent()).toMatchObject([
    {
      to: ['sam@example.org'],
      cc: ['desk@library.example'],
      bcc: ['shelf@library.example'],
      subject: 'The ladder',
      text: 'Is it free on Saturday?',
    },
  ]);
});

test.each([
  ['subject', { subject: '   ' }, 'Subject:    \r\n'],
  ['text', { text: '   ' }, `\r\n\r\n${Buffer.from('   ').toString('base64')}\r\n`],
])('it sends a mail whose %s holds only spaces, and keeps them', async (_name, words, went) => {
  const ctx = await setupTest();
  const sent = await ctx.act('google.mail-send', { ...ctx.mail, ...words });

  const [mail] = ctx.mailbox.listSent();

  expect(sent.kind).toBe('done');
  expect(Buffer.from(mail?.raw ?? '').toString('latin1')).toContain(went);
});

test('it answers a mail with a text that holds only spaces', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from: 'sam@example.org', subject: 'The ladder' });
  const sent = await ctx.act('google.mail-reply', { messageID, text: '   ' });

  expect(sent.kind).toBe('done');
  expect(ctx.readSent()).toMatchObject([{ subject: 'Re: The ladder', text: '' }]);
});

test.each([
  ['an empty', ''],
  ['a null', null],
])('it sends plain text alone for %s HTML, and shows none on the card', async (_name, html) => {
  const ctx = await setupTest();

  ctx.asks.add('google.mail-send');

  await ctx.act('google.mail-send', { ...ctx.mail, html });

  const [card] = await ctx.readCards();

  await ctx.approve([]);

  const [mail] = ctx.mailbox.listSent();
  const raw = Buffer.from(mail?.raw ?? '').toString('latin1');

  expect(JSON.stringify(card?.description)).not.toContain('HTML');
  expect(raw).toContain('text/plain');
  expect(raw).not.toContain('text/html');
});

test.each([
  ['an empty', ''],
  ['a null', null],
])('it sends the text that you changed on the card of a mail with %s HTML', async (_name, html) => {
  const ctx = await setupTest();

  ctx.asks.add('google.mail-send');

  await ctx.act('google.mail-send', { ...ctx.mail, html });
  await ctx.approve([{ path: ['text'], value: 'Is it free on Sunday?' }]);

  expect(ctx.readSent()).toMatchObject([{ text: 'Is it free on Sunday?' }]);
});

test.each([
  ['an empty', ''],
  ['a null', null],
])('it answers a mail in plain text alone for %s HTML', async (_name, html) => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from: 'sam@example.org', subject: 'The ladder' });
  const sent = await ctx.act('google.mail-reply', { messageID, text: 'Ten works.', html });

  const [mail] = ctx.mailbox.listSent();
  const raw = Buffer.from(mail?.raw ?? '').toString('latin1');

  expect(sent.kind).toBe('done');
  expect(raw).toContain('text/plain');
  expect(raw).not.toContain('text/html');
});

test('it sends a mail whose words you changed to spaces on its card', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-send', ctx.mail);

  await ctx.approve([
    { path: ['subject'], value: '   ' },
    { path: ['text'], value: '   ' },
  ]);

  expect(ctx.readSent()).toMatchObject([{ subject: '', text: '' }]);
});

test('it sends a line break in a subject as a space, in one header that adds nobody', async () => {
  const ctx = await setupTest();

  const sent = await ctx.act('google.mail-send', {
    ...ctx.mail,
    subject: 'The ladder\r\nBcc: kim@example.org',
  });

  expect({ kind: sent.kind, headers: ctx.listSentHeaders() }).toStrictEqual({
    kind: 'done',
    headers: [['To: sam@example.org', 'Subject: The ladder Bcc: kim@example.org']],
  });
});

test('it sends a line break that you put in the subject on the card as a space, and adds nobody', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.mail-send');

  await ctx.act('google.mail-send', ctx.mail);
  await ctx.approve([{ path: ['subject'], value: 'The ladder\nBcc: kim@example.org' }]);

  expect(ctx.listSentHeaders()).toStrictEqual([
    ['To: sam@example.org', 'Subject: The ladder Bcc: kim@example.org'],
  ]);
});

test('it answers a mail that it sent with a line break in its subject, and adds nobody', async () => {
  const ctx = await setupTest();

  const sent = await ctx.act('google.mail-send', {
    ...ctx.mail,
    subject: 'The ladder\nBcc: kim@example.org',
  });

  invariant(sent.kind === 'done', 'the mail went');

  const messageID = z.object({ messageID: z.string() }).parse(sent.value).messageID;

  await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  expect(ctx.listSentHeaders().at(-1)).toStrictEqual([
    'To: sam@example.org',
    'Subject: Re: The ladder Bcc: kim@example.org',
  ]);
});

test('it sends a draft with a line break in its subject to nobody more', async () => {
  const ctx = await setupTest();

  const draftID = await ctx.writeDraft({
    ...ctx.mail,
    subject: 'The ladder\nBcc: kim@example.org',
  });

  await ctx.act('google.mail-send-draft', { draftID });

  expect(ctx.listSentHeaders()).toStrictEqual([
    ['To: sam@example.org', 'Subject: The ladder Bcc: kim@example.org'],
  ]);
});

test.each([
  ['an empty subject', { subject: '' }],
  ['an empty text', { text: '' }],
])('it refuses a mail with %s', async (_name, words) => {
  const ctx = await setupTest();
  const sent = await ctx.act('google.mail-send', { ...ctx.mail, ...words });

  expect(sent.kind).toBe('invalid');
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it opens a mail that it sent by the ID that the send returned', async () => {
  const ctx = await setupTest();
  const sent = await ctx.act('google.mail-send', ctx.mail);

  invariant(sent.kind === 'done', 'the mail went');

  const messageID = z.object({ messageID: z.string() }).parse(sent.value).messageID;

  const read = await ctx.act('google.mail-read', { messageID });

  expect(read).toMatchObject({ value: { messageID, subject: 'The ladder' } });
});

test('it refuses an address that it can not write to, with no card and no request', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = (input) => (input.operation === 'google.mail-send' ? 'ask' : 'allow');

  const before = ctx.google.requests.length;

  const sent = await ctx.act('google.mail-send', { ...ctx.mail, to: ['zoë@example.org'] });
  const cards = await ctx.readCards();

  expect(sent.kind).toBe('invalid');
  expect(cards).toStrictEqual([]);
  expect(ctx.google.requests).toHaveLength(before);
});

test.each(['SAM@BÜCHER.EXAMPLE', 'sam@bücher.example.', 'Sam@xn--bcher-kva.example'])(
  'it sends, answers and sends a draft to nobody that you blocked, written as %j',
  async (address) => {
    const ctx = await setupTest();
    const messageID = await ctx.takeIn({ from: address, subject: 'The ladder' });
    const draftID = await ctx.writeDraft({ ...ctx.mail, to: [address] });

    ctx.rules.rule = (input) =>
      input.impact.destinations.some((place) => place.id === 'sam@bücher.example')
        ? 'deny'
        : 'allow';

    const ends = [
      await ctx.act('google.mail-send', { ...ctx.mail, to: [address] }),
      await ctx.act('google.mail-send', { ...ctx.mail, bcc: [address] }),
      await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' }),
      await ctx.act('google.mail-send-draft', { draftID }),
    ];

    expect(ends.map((end) => end.kind)).toStrictEqual(['denied', 'denied', 'denied', 'denied']);
    expect(ctx.readSent()).toStrictEqual([]);
  },
);

test('it writes the domain of an address in its ASCII form, in a mail and in a draft', async () => {
  const ctx = await setupTest();

  const mail = { ...ctx.mail, to: ['Sam@Bücher.example'], cc: ['kim@bücher.example'] };

  const draftID = await ctx.writeDraft(mail);

  await ctx.act('google.mail-send', mail);
  await ctx.act('google.mail-send-draft', { draftID });

  const people = { to: ['sam@xn--bcher-kva.example'], cc: ['kim@xn--bcher-kva.example'] };

  expect(ctx.readSent()).toMatchObject([people, people]);
});

test('it shows the whole mail on its card, and sends the words as you changed them', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-send', { ...ctx.mail, html: '<p>Is it free?</p>', replyWake: '12h' });

  const [card] = await ctx.readCards();

  await ctx.approve([
    { path: ['subject'], value: 'The long ladder' },
    { path: ['text'], value: 'Is it free on Sunday?' },
  ]);

  expect(card).toMatchObject({
    description: {
      value: {
        sentence: 'Send a mail to sam@example.org',
        approveLabel: 'Send',
        fields: expect.arrayContaining([
          { label: 'From', value: 'robin@library.example' },
          { label: 'To', value: 'sam@example.org' },
          expect.objectContaining({ label: 'As HTML' }),
          { label: 'An answer wakes the assistant', value: 'for 12 hours' },
        ]),
      },
    },
  });

  expect(ctx.readSent()).toMatchObject([
    { subject: 'The long ladder', text: 'Is it free on Sunday?' },
  ]);

  expect(ctx.google.requests.at(-1)?.body).not.toContain('text/html');
});

test('it answers a mail in its thread, to the place that the mail asks for', async () => {
  const ctx = await setupTest();

  const messageID = await ctx.takeIn({
    from: 'Sam Plum <sam@example.org>',
    subject: 'The ladder',
    replyTo: 'Orders@Example.org',
    messageID: 'one@example.org',
    threadID: 't-ladder',
  });

  await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  expect(ctx.readSent()).toMatchObject([
    {
      threadID: 't-ladder',
      to: ['orders@example.org'],
      cc: [],
      subject: 'Re: The ladder',
      references: '<one@example.org>',
    },
  ]);
});

test('it names the mail that an answer answers on its card, with the day on your clock', async () => {
  const ctx = await setupTest();

  await ctx.advance(8 * 60 * 60_000);

  const messageID = await ctx.takeIn({
    from: 'Sam Plum <sam@example.org>',
    subject: 'The ladder',
  });

  ctx.asks.add('google.mail-reply');

  await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Reply to sam@example.org about The ladder',
          fields: expect.arrayContaining([
            { label: 'In reply to', value: 'Sam Plum <sam@example.org>, 2 Mar 2027, "The ladder"' },
          ]),
        },
      },
    },
  ]);
});

test('it says on the card that a change of the text drops the HTML', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.mail-send');

  await ctx.act('google.mail-send', { ...ctx.mail, html: '<p>Is it free?</p>' });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          fields: expect.arrayContaining([
            {
              label: 'If you change the text',
              value: 'The HTML version of this mail is dropped, and nixie sends your text alone.',
            },
          ]),
        },
      },
    },
  ]);
});

test('it says nothing of dropped HTML on the card of a draft, which goes as it is', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft({ ...ctx.mail, html: '<p>Is it free?</p>' });

  ctx.asks.add('google.mail-send-draft');

  await ctx.act('google.mail-send-draft', { draftID });

  const [card] = await ctx.readCards();

  const shown = JSON.stringify(card?.description);

  expect(shown).toContain('As HTML');
  expect(shown).not.toContain('is dropped');
});

test.each([
  ['an address that nixie can not write to', 'Zoë <zoë@example.org>', 'bad-address'],
  ['nobody but the account itself', 'Robin <ROBIN@library.example>', 'nobody-left'],
])('it refuses to answer a mail from %s', async (_name, from, kind) => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from, to: ['robin@library.example'] });
  const sent = await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  expect(sent).toMatchObject({ kind: 'refused', refusal: { kind } });
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it checks a queued reply against Gmail after forgetting the local message and restarting', async () => {
  const ctx = await setupTest();

  const messageID = await ctx.takeIn({
    from: 'sam@example.org',
    subject: 'The ladder',
    messageID: 'one@example.org',
  });

  await ctx.act('kernel.pause');

  const queued = await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  await ctx.forgetLocal({ type: 'google.message', id: messageID });
  await ctx.crash();
  await ctx.act('kernel.resume');
  await ctx.advance(5000);

  expect({ queued, sent: ctx.readSent() }).toMatchObject({
    queued: { kind: 'sending' },
    sent: [{ to: ['sam@example.org'], references: '<one@example.org>' }],
  });
});

test('it applies a new rule to the queued recipient and account after the original is gone', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from: 'sam@example.org', subject: 'The ladder' });

  await ctx.act('kernel.pause');

  const queued = await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  await ctx.forgetLocal({ type: 'google.message', id: messageID });

  const denied: string[] = [];

  ctx.rules.rule = (input) => {
    if (
      input.operation === 'google.mail-reply' &&
      input.impact.destinations.some((place) => place.id === 'sam@example.org') &&
      input.impact.uses?.some((item) => item.id === ctx.accountID) === true
    ) {
      denied.push(input.operation);

      return 'deny';
    }

    return 'allow';
  };

  await ctx.act('kernel.resume');
  await ctx.advance(5000);

  expect({ queued: queued.kind, denied, sent: ctx.readSent() }).toStrictEqual({
    queued: 'sending',
    denied: ['google.mail-reply'],
    sent: [],
  });
});

test('it refuses a queued reply when the live recipient changed after the local mail was forgotten', async () => {
  const ctx = await setupTest();

  const googleID = ctx.mailbox.deliver({ from: 'sam@example.org', subject: 'The ladder' });

  const messageID = await ctx.takeInSent();

  await ctx.act('kernel.pause');

  const queued = await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  await ctx.forgetLocal({ type: 'google.message', id: messageID });

  const original = ctx.mailbox.messages.get(googleID);

  invariant(original);

  const raw = Buffer.from(original.raw)
    .toString('utf8')
    .replaceAll('sam@example.org', 'eve@example.org');

  ctx.mailbox.messages.set(googleID, { ...original, raw: Buffer.from(raw) });

  await ctx.act('kernel.resume');
  await ctx.advance(5000);

  expect({ queued, sent: ctx.readSent(), notices: ctx.listNotices() }).toMatchObject({
    queued: { kind: 'sending' },
    sent: [],
    notices: [
      { kind: 'sent', outcome: { kind: 'failed', reason: expect.stringContaining('people') } },
    ],
  });
});

test('it sends the unchanged Gmail draft once after forgetting its local copy', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft({ ...ctx.mail, bcc: ['shelf@library.example'] });

  await ctx.act('kernel.pause');

  const queued = await ctx.act('google.mail-send-draft', { draftID });

  await ctx.forgetLocal({ type: 'google.draft', id: draftID });
  await ctx.act('kernel.resume');
  await ctx.advance(5000);

  expect({ queued, sent: ctx.readSent(), notices: ctx.listNotices() }).toMatchObject({
    queued: { kind: 'sending' },
    sent: [{ to: ['sam@example.org'], bcc: ['shelf@library.example'] }],
    notices: [{ kind: 'done' }],
  });
});

test('it refuses a changed Gmail draft after forgetting its local copy', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft(ctx.mail);

  await ctx.act('kernel.pause');

  const queued = await ctx.act('google.mail-send-draft', { draftID });

  await ctx.forgetLocal({ type: 'google.draft', id: draftID });

  const googleID = [...ctx.mailbox.drafts.keys()].join('');

  ctx.mailbox.writeDraft({ to: ['eve@example.org'], subject: 'The ladder' }, googleID);

  await ctx.act('kernel.resume');
  await ctx.advance(5000);

  expect({ queued, sent: ctx.readSent(), notices: ctx.listNotices() }).toMatchObject({
    queued: { kind: 'sending' },
    sent: [],
    notices: [
      { kind: 'sent', outcome: { kind: 'failed', reason: expect.stringContaining('gmail_read') } },
    ],
  });
});

test('it leaves a reply waiting for approval after you forget the original mail', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from: 'Sam Plum <sam@example.org>' });

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });
  await ctx.act('kernel.forget', { subject: { type: 'google.message', id: messageID } });
  await ctx.settle();

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it sends a draft to the people of its card, and takes the draft out', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft({ ...ctx.mail, bcc: ['Shelf@library.example'] });
  const sent = await ctx.actInHome('google.mail-send-draft', { draftID });

  expect(sent).toMatchObject({
    kind: 'done',
    value: { replyTriggerID: null, replyWakesUntilMs: null },
  });

  expect(ctx.readSent()).toMatchObject([
    { to: ['sam@example.org'], bcc: ['shelf@library.example'], subject: 'The ladder' },
  ]);

  expect(ctx.mailbox.drafts.size).toBe(0);
});

test('it sends no draft that changed in Gmail, and does so once it was read again', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft(ctx.mail);

  const googleID = [...ctx.mailbox.drafts.keys()].join('');

  ctx.mailbox.writeDraft({ to: ['eve@example.org'], subject: 'The ladder' }, googleID);

  const refused = await ctx.act('google.mail-send-draft', { draftID });

  const before = ctx.readSent();

  await ctx.act('google.mail-read', { draftID });

  const sent = await ctx.act('google.mail-send-draft', { draftID });

  expect(refused).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('gmail_read') },
  });

  expect(before).toStrictEqual([]);
  expect(sent.kind).toBe('done');
  expect(ctx.readSent()).toMatchObject([{ to: ['eve@example.org'] }]);
});

test('it finds a mail that went although its answer was lost, and sends it once', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.address === ctx.sendAddress;

  const startedAtMs = ctx.clock.now();

  const sent = await ctx.actOverTime('google.mail-send', ctx.mail, [
    { type: 'threads.thread', id: 'home' },
  ]);

  await ctx.advance(300_000);

  expect(sent.result.kind).toBe('sending');

  // An answer wakes for 7 days from the attempt, however late nixie finds the mail.
  expect(ctx.listNotices()).toMatchObject([
    { kind: 'done', value: { replyWakesUntilMs: startedAtMs + 7 * 24 * 60 * 60_000 } },
  ]);

  expect(ctx.readSent()).toHaveLength(1);
});

test('it returns the ID that a search gave a mail before nixie found that it went', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.address === ctx.sendAddress;

  await ctx.actOverTime('google.mail-send', ctx.mail);

  const messageID = await ctx.takeInSent();

  await ctx.advance(300_000);

  const wait = await ctx.waitForMail({ accountID: ctx.accountID, answersID: messageID });

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done', value: { messageID } }]);
  expect(wait.kind).toBe('done');
});

test('it asks you about a mail that Google never heard, and sends nothing again', async () => {
  const ctx = await setupTest();

  const silence = { isOver: false };

  ctx.google.hooks.isSilent = (request, when) =>
    !silence.isOver && when === 'before' && request.address === ctx.sendAddress;

  // Google hears again once nixie looks, so a second send would arrive.
  ctx.google.hooks.onRequest = () => {
    silence.isOver = true;

    return Promise.resolve();
  };

  await ctx.actOverTime('google.mail-send', ctx.mail);
  await ctx.advance(300_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it finds a mail in the sent ones when the search lags and Gmail changed its Message-ID', async () => {
  const ctx = await setupTest();

  // Gmail takes the mail under a Message-ID of its own, and no answer comes.
  ctx.google.answers.set(ctx.sendAddress, () => {
    const body = ctx.google.requests.at(-1)?.body ?? '';
    const raw = z.object({ raw: z.string() }).parse(JSON.parse(body)).raw;
    const headers = parseMailHeaders(Buffer.from(raw, 'base64url'));

    ctx.mailbox.deliver({
      labels: ['SENT'],
      subject: 'The ladder',
      headers: [['X-Google-Original-Message-ID', headers.get('message-id')?.[0] ?? '']],
    });

    return Response.json({});
  });

  ctx.google.hooks.isSilent = (request, when) =>
    when === 'after' && request.address === ctx.sendAddress;

  await ctx.actOverTime('google.mail-send', ctx.mail);
  await ctx.advance(300_000);

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
});

test.each([
  ['fails', {}],
  ['fails and names a limit', { error: { errors: [{ reason: 'rateLimitExceeded' }] } }],
])('it looks for a mail that Gmail took before it %s, and sends it once', async (_name, body) => {
  const ctx = await setupTest();

  ctx.google.answers.set(ctx.sendAddress, () => {
    const asked = z.object({ raw: z.string() });
    const raw = asked.parse(JSON.parse(ctx.google.requests.at(-1)?.body ?? '')).raw;
    const headers = parseMailHeaders(Buffer.from(raw, 'base64url'));
    const messageID = headers.get('message-id')?.[0]?.slice(1, -1) ?? '';

    ctx.mailbox.deliver({ labels: ['SENT'], subject: 'The ladder', messageID });

    return Response.json(body, { status: 500 });
  });

  await ctx.actOverTime('google.mail-send', ctx.mail);
  await ctx.advance(300_000);

  const tries = ctx.google.requests.filter((request) => request.address === ctx.sendAddress);

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
  expect(tries).toHaveLength(1);
});

test('it says that Gmail refused a mail, and asks you nothing', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(ctx.sendAddress, () =>
    Response.json({ error: { errors: [{ reason: 'invalidArgument' }] } }, { status: 400 }),
  );

  const sent = await ctx.act('google.mail-send', ctx.mail);
  const cards = await ctx.readCards();

  expect(sent).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'Google refused it (400, invalidArgument).' },
  });

  expect(cards).toStrictEqual([]);
});

test('it sends no mail more than 24 hours after its yes', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(ctx.sendAddress, () => {
    ctx.google.answers.delete(ctx.sendAddress);

    return Response.json({}, { status: 429, headers: { 'retry-after': '90000' } });
  });

  await ctx.actOverTime('google.mail-send', ctx.mail);
  await ctx.advance(25 * 60 * 60_000);

  expect(ctx.listNotices()).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed', tooLate: true } },
  ]);

  expect(ctx.readSent()).toStrictEqual([]);
});

test('it keeps the HTML of a mail whose subject alone you changed', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-send', { ...ctx.mail, html: '<p>Is it free?</p>' });
  await ctx.approve([{ path: ['subject'], value: 'The long ladder' }]);

  const [sent] = ctx.mailbox.listSent();
  const raw = Buffer.from(sent?.raw ?? []).toString('latin1');

  expect(ctx.readSent()).toMatchObject([{ subject: 'The long ladder' }]);
  expect(raw).toContain('text/html');
});

test('it refuses a new subject for an answer on its card, and sends nothing', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn({ from: 'sam@example.org', subject: 'The ladder' });

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-reply', { messageID, text: 'Ten works.' });

  const answered = await ctx.approve([{ path: ['subject'], value: 'The long ladder' }]);
  const cards = await ctx.readCards();

  expect(answered).toMatchObject({ kind: 'done', value: { kind: 'invalid-edit' } });
  expect(cards).toHaveLength(1);
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it refuses any change of a stored draft on its card, and sends nothing', async () => {
  const ctx = await setupTest();
  const draftID = await ctx.writeDraft(ctx.mail);

  ctx.rules.rule = (input) => (input.effects.includes('google.mail-send') ? 'ask' : 'allow');

  await ctx.act('google.mail-send-draft', { draftID });

  const answered = await ctx.approve([{ path: ['text'], value: 'Is it free on Sunday?' }]);
  const cards = await ctx.readCards();

  expect(answered).toMatchObject({ kind: 'done', value: { kind: 'invalid-edit' } });
  expect(cards).toHaveLength(1);
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it names itself nowhere in a mail with a layout', async () => {
  const ctx = await setupTest();

  await ctx.act('google.mail-send', { ...ctx.mail, html: '<p>Is it free?</p>' });

  const [sent] = ctx.mailbox.listSent();
  const raw = Buffer.from(sent?.raw ?? []).toString('latin1');

  expect(raw).toContain('multipart/alternative');
  expect(raw.toLowerCase()).not.toContain('nixie');
});

test('it waits as long as Google asks, and sends the mail then', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set(ctx.sendAddress, () => {
    ctx.google.answers.delete(ctx.sendAddress);

    return Response.json({}, { status: 429, headers: { 'retry-after': '40' } });
  });

  const sent = await ctx.actOverTime('google.mail-send', ctx.mail);

  expect(sent.result.kind).toBe('done');
  expect(sent.tookMs).toBeGreaterThanOrEqual(40_000);
  expect(ctx.readSent()).toHaveLength(1);
});

test('it refuses files that you forgot or that nixie never had', async () => {
  const ctx = await setupTest();
  const sent = await ctx.act('google.mail-send', { ...ctx.mail, files: ['b8f0c1d2'] });

  expect(sent.kind).not.toBe('done');
  expect(ctx.readSent()).toStrictEqual([]);
});

test('it sends from the account of a thread that is held to one of two', async () => {
  const ctx = await setupTest();

  await ctx.connect({ subject: '1002', address: 'wren@garden.example' });

  const both = await ctx.act('google.mail-send', ctx.mail);
  const named = await ctx.act('google.mail-send', { ...ctx.mail, accountID: ctx.accountID });

  expect(both).toMatchObject({ kind: 'refused', refusal: { kind: 'choose-account' } });
  expect(named.kind).toBe('done');
});

test.each(['before', 'after'])(
  'it catches an early reply when the message goes %s a probe past the reply deadline',
  async (timing) => {
    const ctx = await setupTest();

    ctx.google.hooks.isSilent = (request, when) =>
      when === 'after' && request.address === ctx.sendAddress;

    const startedAtMs = ctx.clock.now();

    await ctx.actOverTime('google.mail-send', { ...ctx.mail, replyWake: '4m' }, [
      { type: 'threads.thread', id: 'home' },
    ]);

    const feature = ctx.getFeature().feature;
    const host = ctx.getHost();

    const queued = await host.read(feature, (tx) =>
      tx.db.selectFrom('google_sent').select('message_id').executeTakeFirstOrThrow(),
    );

    const subject = { type: 'google.message', id: queued.message_id };

    if (timing === 'before') {
      await ctx.forgetLocal(subject);
    }

    const [sent] = ctx.readSent();

    invariant(sent !== undefined, 'Gmail accepted the mail');

    ctx.mailbox.deliver({ subject: 'Re: The ladder', threadID: sent.threadID });

    // Advance history past the reply before the probe, then settle before the next poll.
    await ctx.advance(startedAtMs + 330_000 - ctx.clock.now());

    const before = await ctx.readWakes();

    await ctx.advance(60_000);

    const pending = await host.read(feature, (tx) =>
      tx.db.selectFrom('google_sent').select(['event_id', 'is_read']).executeTakeFirstOrThrow(),
    );

    if (timing === 'after') {
      await ctx.forgetLocal(subject);
    }

    await ctx.advance(120_000);
    await ctx.advance(120_000);

    const state = await host.read(feature, (tx) => tx.readSubjectState(subject));
    const receipts = await host.readKindPayloads('google.mail-sent');
    const wakes = await ctx.readWakes();

    expect(before).toStrictEqual([]);
    expect(pending).toStrictEqual({ event_id: expect.any(String), is_read: 0 });

    expect(
      receipts.map((receipt) => (receipt.kind === 'present' ? receipt.payload : null)),
    ).toStrictEqual([{ threadGoogleID: sent.threadID }]);

    expect(state).toBe('erased');

    expect(ctx.listNotices()).toMatchObject([
      { kind: 'done', value: { messageID: subject.id, replyWakesUntilMs: startedAtMs + 240_000 } },
    ]);

    expect(ctx.readSent()).toHaveLength(1);
    expect(wakes).toStrictEqual(['Re: The ladder']);
  },
);
