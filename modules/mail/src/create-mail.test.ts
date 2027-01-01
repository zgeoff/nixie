import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startMailHost } from './test-utils/start-mail-host.ts';
import type { LinkedText } from './types.ts';

test('it sends a mail from the connected address, and returns its ID, its thread and its wait', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const sent = await ctx.actInHome('mail.send', {
    to: ['Sam@Example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  expect({ sent, taken: ctx.service.sent.map((taken) => taken.mail) }).toMatchObject({
    sent: {
      kind: 'done',
      value: {
        mailID: expect.any(String),
        threadID: expect.any(String),
        replyTriggerID: expect.any(String),
        replyWakesUntilMs: ctx.clock.now() + 7 * 24 * 3_600_000,
      },
    },
    taken: [
      {
        from: 'nixie@mail.example',
        to: ['sam@example.org'],
        subject: 'Saturday at 10',
        text: 'Does 10 suit you?',
      },
    ],
  });
});

test('it wakes the conversation that sent a mail when the reply comes, with who wrote and the subject', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  ctx.deliver({ inReplyTo, subject: 'Re: Saturday at 10', from: 'Sam <sam@example.org>' });
  ctx.deliver({ messageID: 'other@example.org', subject: 'Something else' });

  await ctx.advance(20_000);

  expect(ctx.state.seen).toStrictEqual([
    [
      expect.stringMatching(
        /^mail\.arrived: \{"mailID":"[^"]+","threadID":"[^"]+","from":"sam@example\.org","subject":"Re: Saturday at 10"\}$/u,
      ),
    ],
  ]);
});

test('it wakes for a reply that came before nixie recorded that the mail went', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'taken-in-silence';

  const sending = ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  await ctx.advance(1000);

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the service took the mail');

  ctx.deliver({ inReplyTo });

  await ctx.advance(80_000);

  const heard = await sending;

  expect({
    heard: heard.kind,
    late: ctx.listNotices().map((notice) => notice.kind),
    turns: ctx.state.seen.length,
  }).toStrictEqual({ heard: 'sending', late: ['done'], turns: 1 });
});

test('it counts the time that a reply wakes from the attempt that sent the mail', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'taken-in-silence';

  const startedAtMs = ctx.clock.now();

  void ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
    replyWake: '1h',
  });

  // The attempt hears nothing for a minute, and the look after it finds the mail.
  await ctx.advance(80_000);

  // The attempt can begin a step of the clock after the call.
  const firstMs = startedAtMs + 3_600_000;

  expect(ctx.listNotices()).toMatchObject([
    {
      kind: 'done',
      value: { replyWakesUntilMs: expect.toBeWithin(firstMs, firstMs + 2001) },
    },
  ]);
});

test('it counts the time that a reply wakes from your answer when you alone can say that the mail went', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'lost-in-silence';

  void ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
    replyWake: '1h',
  });

  await ctx.advance(80_000);

  const [card] = await ctx.readCards();

  invariant(card !== undefined, 'nixie asks whether it went');

  await ctx.advance(10 * 60_000, 60_000);
  await ctx.act('kernel.answer', { questionID: card.id, choice: 'happened' });

  // More than an hour after the attempt, and less than one after your answer.
  await ctx.advance(55 * 60_000, 60_000);

  const listed = await ctx.listMail({ box: 'sent' });

  const [mail] = listed.mails;

  invariant(mail !== undefined, 'the mail is in the list');

  const inReplyTo = `${mail.mailID}@mail.example`;

  ctx.deliver({ inReplyTo });

  await ctx.advance(20_000);

  expect(ctx.state.seen).toHaveLength(1);
});

test('it wakes nobody for a reply once the wait that the result names is stopped', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const sent = await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  const result = z.object({ value: z.object({ replyTriggerID: z.string() }) }).parse(sent);

  await ctx.actInHome('threads.stop-wait', {
    triggerID: result.value.replyTriggerID,
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  ctx.deliver({ inReplyTo });

  await ctx.advance(20_000);

  expect(ctx.state.seen).toStrictEqual([]);
});

test('it wakes for a reply that comes within a time shorter than the window between two wakes', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
    replyWake: '5m',
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  ctx.deliver({ inReplyTo });

  await ctx.advance(20_000);

  expect(ctx.state.seen).toHaveLength(1);
});

test('it wakes at once for a reply that comes after the window of two replies of one look', async () => {
  const ctx = await startMailHost({
    settings: { hostPollIntervalMs: 20_000, wakeWindowMs: 120_000, replyExpiryMs: 3_600_000 },
  });

  await ctx.connect();

  await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  ctx.deliver({ inReplyTo, messageID: 'first@example.org' });
  ctx.deliver({ inReplyTo, messageID: 'second@example.org' });

  await ctx.advance(20_000);
  await ctx.advance(140_000);

  const before = ctx.state.seen.length;

  ctx.deliver({ inReplyTo, messageID: 'third@example.org' });

  await ctx.advance(20_000);

  expect({ before, after: ctx.state.seen.length }).toStrictEqual({ before: 1, after: 2 });
});

test('it holds the second reply to a mail back until the window of the settings is over', async () => {
  const ctx = await startMailHost({
    settings: { hostPollIntervalMs: 20_000, wakeWindowMs: 120_000, replyExpiryMs: 3_600_000 },
  });

  await ctx.connect();

  await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  ctx.deliver({ inReplyTo, messageID: 'first@example.org' });

  await ctx.advance(20_000);

  ctx.deliver({ inReplyTo, messageID: 'second@example.org' });

  await ctx.advance(60_000);

  const during = ctx.state.seen.length;

  await ctx.advance(60_000);

  expect({ during, after: ctx.state.seen.length }).toStrictEqual({ during: 1, after: 2 });
});

test('it wakes for a reply as long as the settings say, and says so on the card', async () => {
  const ctx = await startMailHost({
    settings: { hostPollIntervalMs: 20_000, wakeWindowMs: 60_000, replyExpiryMs: 3 * 86_400_000 },
  });

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Saturday', text: 'Hi' });

  const [card] = await ctx.readCards();

  expect(card?.description).toMatchObject({
    value: {
      fields: expect.toIncludeAnyMembers([
        { label: 'An answer wakes the assistant', value: 'for 3 days, the default' },
      ]),
    },
  });
});

test('it asks the mail service as often as the settings say', async () => {
  const ctx = await startMailHost({
    settings: { hostPollIntervalMs: 5000, wakeWindowMs: 60_000, replyExpiryMs: 3_600_000 },
  });

  await ctx.connect();

  const before = ctx.service.asked.length;

  await ctx.advance(20_000);

  expect(ctx.service.asked.length - before).toBe(4);
});

test('it sends a mail once, and wakes for its reply, when nixie dies after the service took it', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const crashed: { next?: Promise<void> } = {};

  ctx.service.answers.onTaken = () => {
    delete ctx.service.answers.onTaken;
    crashed.next = ctx.crash();
  };

  void ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
  });

  await ctx.advance(1000);

  await crashed.next;

  await ctx.advance(80_000);

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the service took the mail');

  ctx.deliver({ inReplyTo, subject: 'Re: Saturday at 10' });

  await ctx.advance(20_000);

  const cards = await ctx.readCards();

  expect({
    sent: ctx.service.sent.length,
    cards: cards.length,
    woke: ctx.state.seen.flat().filter((text) => text.includes('Re: Saturday at 10')).length,
  }).toStrictEqual({ sent: 1, cards: 0, woke: 1 });
});

test('it wakes nobody for a reply that comes after the time that the mail named', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'Does 10 suit you?',
    replyWake: '1h',
  });

  const inReplyTo = ctx.service.sent[0]?.messageID;

  invariant(inReplyTo !== undefined, 'the mail went out');

  await ctx.advance(2 * 3_600_000, 60_000);

  ctx.deliver({ inReplyTo });

  await ctx.advance(20_000);

  expect(ctx.state.seen).toStrictEqual([]);
});

test('it sets no wait for a mail whose sender wants no wake', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const sent = await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday at 10',
    text: 'No answer needed.',
    replyWake: 'off',
  });

  expect(sent).toMatchObject({
    kind: 'done',
    value: { replyTriggerID: null, replyWakesUntilMs: null },
  });
});

test.each([
  ['an address with a name', { to: ['Sam <sam@example.org>'] }],
  ['an address with a comma', { to: ['sam@example.org,eve@example.org'] }],
  ['two addresses with a space after the comma', { to: ['press@example.org, ink@example.org'] }],
  ['an address with a line break', { to: ['sam@example.org\r\nBcc: eve@example.org'] }],
  ['an address with a hidden sign', { to: ['sam@exam\u{200B}ple.org'] }],
  ['an address with a leading direction mark', { to: ['\u{200E}press@example.org'] }],
  ['an address with a leading space', { to: [' press@example.org'] }],
  ['an address ending in a dot', { to: ['press@example.org.'] }],
  ['a non-ASCII mail domain', { to: ['press@stüdio.example'] }],
  ['an IP address in brackets', { to: ['press@[127.0.0.1]'] }],
  ['an address in wide letters', { to: ['ｓam@example.org'] }],
  ['a quoted address', { to: ['"sam"@example.org'] }],
  ['no address', { to: [] }],
  ['21 addresses', { to: Array.from({ length: 21 }, (_, index) => `a${String(index)}@b.example`) }],
  ['an empty subject', { subject: '' }],
  ['an empty text', { text: '' }],
  ['a wake of 0 minutes', { replyWake: '0m' }],
])('it refuses %s before any card, and sends nothing', async (_name, wrong) => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  const refused = await ctx.act('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday',
    text: 'Hi',
    ...wrong,
  });

  const cards = await ctx.readCards();

  expect({ kind: refused.kind, cards, submissions: ctx.service.sendAttempts }).toStrictEqual({
    kind: 'invalid',
    cards: [],
    submissions: 0,
  });
});

test('it sends a mail whose subject and text are only spaces', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: '  ', text: ' \n' });
  await ctx.advance(1000);

  // Reading the mail back trims both.
  expect(ctx.service.sent).toMatchObject([
    { mail: { to: ['sam@example.org'], subject: '', text: '' } },
  ]);
});

test('it sends a mail whose subject and text you changed to spaces on its card', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Saturday', text: 'Hi' });

  await ctx.approveCard([
    { path: ['subject'], value: '  ' },
    { path: ['text'], value: ' \n' },
  ]);

  await ctx.advance(1000);

  // Reading the mail back trims both.
  expect(ctx.service.sent).toMatchObject([
    { mail: { to: ['sam@example.org'], subject: '', text: '' } },
  ]);
});

test.each([
  ['the call', { subject: 'The ladder\nBcc: kim@example.org' }, []],
  [
    'your edit on the card',
    { subject: 'The ladder' },
    [{ path: ['subject'], value: 'The ladder\r\nBcc: kim@example.org' }],
  ],
])(
  'it sends a line break that %s puts in a subject as a space, in one header that adds nobody',
  async (_name, words, edits) => {
    const ctx = await startMailHost();

    await ctx.connect();

    ctx.state.asksFirst = true;

    await ctx.act('mail.send', { to: ['sam@example.org'], text: 'Hi', ...words });
    await ctx.approveCard(edits);
    await ctx.advance(1000);

    const [taken] = ctx.service.sent;

    const [head = ''] = Buffer.from(taken?.raw ?? '')
      .toString('latin1')
      .split('\r\n\r\n');

    const lines = head.split(/\r\n|\r|\n/u);

    expect(lines.filter((line) => /^(?:to|cc|bcc|subject):/iu.test(line))).toStrictEqual([
      'To: sam@example.org',
      'Subject: The ladder Bcc: kim@example.org',
    ]);
  },
);

test('it answers a mail that it sent with a line break in its subject, and adds nobody', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const sent = await ctx.act('mail.send', {
    to: ['sam@example.org'],
    subject: 'The ladder\nBcc: kim@example.org',
    text: 'Hi',
  });

  const first = z.object({ value: z.object({ mailID: z.string() }) }).parse(sent);

  await ctx.act('mail.reply', { mailID: first.value.mailID, text: 'Ten works.' });
  await ctx.advance(1000);

  const raw = Buffer.from(ctx.service.sent.at(-1)?.raw ?? '').toString('latin1');
  const [head = ''] = raw.split('\r\n\r\n');
  const lines = head.split(/\r\n|\r|\n/u);

  expect(lines.filter((line) => /^(?:to|cc|bcc|subject):/iu.test(line))).toStrictEqual([
    'To: sam@example.org',
    'Subject: Re: The ladder Bcc: kim@example.org',
  ]);
});

test.each(['subject', 'text'])(
  'it sends nothing, and keeps the card, when you empty the %s on it',
  async (name) => {
    const ctx = await startMailHost();

    await ctx.connect();

    ctx.state.asksFirst = true;

    await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Saturday', text: 'Hi' });

    const answered = await ctx.approveCard([{ path: [name], value: '' }]);

    await ctx.advance(1000);

    const cards = await ctx.readCards();

    expect(answered).toMatchObject({ kind: 'invalid-edit' });
    expect(cards).toHaveLength(1);
    expect(ctx.service.sent).toStrictEqual([]);
  },
);

test('it refuses to send, before any card, while no mailbox is connected', async () => {
  const ctx = await startMailHost();

  ctx.state.asksFirst = true;

  const refused = await ctx.act('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday',
    text: 'Hi',
  });

  const cards = await ctx.readCards();

  expect({ refused, cards }).toMatchObject({
    refused: { kind: 'refused', refusal: { kind: 'no-mailbox' } },
    cards: [],
  });
});

test('it asks with a card that shows the whole mail, and sends the words as you changed them', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', {
    to: ['sam@example.org', 'ivy@example.org'],
    subject: 'Saturday',
    text: 'Does 10 suit you?',
  });

  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'the card shows the mail');

  await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
    edits: [
      { path: ['subject'], value: 'Sunday' },
      { path: ['text'], value: 'Does 11 suit you?' },
    ],
  });

  await ctx.advance(1000);

  expect({ card: card.description.value, sent: ctx.service.sent[0]?.mail }).toMatchObject({
    card: {
      sentence: 'Send a mail to sam@example.org and 1 more',
      approveLabel: 'Send',
      fields: [
        { label: 'To', value: 'sam@example.org, ivy@example.org' },
        { label: 'Subject', value: 'Saturday', edit: { kind: 'text', path: ['subject'] } },
        { label: 'Text', value: 'Does 10 suit you?', edit: { kind: 'text', path: ['text'] } },
        { label: 'An answer wakes the assistant', value: 'for 7 days, the default' },
        { label: 'Contacts', value: 'https://api.mail.example' },
      ],
    },
    sent: {
      to: ['sam@example.org', 'ivy@example.org'],
      subject: 'Sunday',
      text: 'Does 11 suit you?',
    },
  });
});

test('it ends a send with the reason when the service refuses it, and wakes nobody for it', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'refused';

  const ended = await ctx.actInHome('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday',
    text: 'Hi',
  });

  const listed = await ctx.listMail({ box: 'sent' });

  expect({ ended, states: listed.mails.map((mail) => mail.state) }).toMatchObject({
    ended: {
      kind: 'sent',
      outcome: { kind: 'failed', reason: 'The mail service does not take this mail.' },
    },
    states: ['failed'],
  });
});

test('it finds the mail at the service when the answer to a send was lost, and sends it once', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'taken-in-silence';

  const sending = ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

  await ctx.advance(80_000);

  const heard = await sending;

  expect({
    heard: heard.kind,
    late: ctx.listNotices().map((notice) => notice.kind),
    sent: ctx.service.sent.length,
  }).toStrictEqual({ heard: 'sending', late: ['done'], sent: 1 });
});

test('it lets the caller go on after 10 seconds without an answer of the service', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.answers.sends = 'taken-in-silence';

  const heard: string[] = [];

  const send = async () => {
    const result = await ctx.act('mail.send', {
      to: ['sam@example.org'],
      subject: 'Hi',
      text: 'Hi',
    });

    heard.push(result.kind);
  };

  const sending = send();

  await ctx.advance(9000);

  const early = [...heard];

  await ctx.advance(2000);

  await sending;

  expect({ early, heard }).toStrictEqual({ early: [], heard: ['sending'] });
});

test.each([
  ['stays silent, and shows no such mail', true],
  ['answers nothing at all', false],
])(
  'it asks you once, and never sends the mail again itself, when the service %s',
  async (_name, findsSent) => {
    const ctx = await startMailHost();

    await ctx.connect();

    ctx.service.answers.sends = 'lost-in-silence';
    ctx.service.answers.findsSent = findsSent;
    void ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

    await ctx.advance(150_000);

    const cards = await ctx.readCards();

    expect({
      cards: cards.length,
      asked: ctx.network.requests.some((place) => place.endsWith('/mail')),
      sent: ctx.service.sent.length,
    }).toStrictEqual({ cards: 1, asked: true, sent: 0 });
  },
);

test('it drops a mail that you approved more than 24 hours before it could go', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.advance(12 * 3_600_000, 3_600_000);
  await ctx.act('kernel.pause', {});

  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'the card shows the mail');

  await ctx.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.advance(24 * 3_600_000, 3_600_000);
  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [{ kind: 'sent', outcome: { kind: 'failed', tooLate: true } }],
    sent: [],
  });
});

test.each([
  ['taken', 'done'],
  ['refused', 'sent'],
] as const)(
  'it keeps the queued mail erased when the service answers %s',
  async (answer, result) => {
    const ctx = await startMailHost();

    await ctx.connect();
    await ctx.act('kernel.pause', {});

    ctx.service.answers.sends = answer;

    await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Saturday', text: 'Hi' });

    const queued = await ctx.listMail({ box: 'sent' });

    const [mail] = queued.mails;

    invariant(mail?.state === 'queued', 'one mail waits to go');

    const forgotten = await ctx.act('mail.forget', { mailID: mail.mailID });

    await ctx.act('kernel.resume', {});
    await ctx.advance(1000);

    const sent = await ctx.countEvents('mail.sent');
    const failed = await ctx.countEvents('mail.failed');
    const listed = await ctx.listMail({ box: 'sent' });

    expect({
      forgotten: forgotten.kind,
      notices: ctx.listNotices().map((notice) => notice.kind),
      sent,
      failed,
      mails: listed.mails,
    }).toStrictEqual({ forgotten: 'done', notices: [result], sent: 0, failed: 0, mails: [] });
  },
);

test('it drops a mail that could not go within 24 hours, and says so', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.advance(24 * 3_600_000, 3_600_000);
  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [{ kind: 'sent', outcome: { kind: 'failed', tooLate: true } }],
    sent: [],
  });
});

test('it keeps in Activity the address that you disconnected', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('mail.disconnect', {});

  const activity = await ctx.act('kernel.activity', {});

  expect(activity).toMatchObject({
    value: {
      records: expect.arrayContaining([
        expect.objectContaining({
          operation: 'mail.disconnect',
          summary: {
            sentence: 'Disconnect the mailbox',
            fields: [{ label: 'Address', value: 'nixie@mail.example' }],
          },
        }),
      ]),
    },
  });
});

test('it keeps none of the words of a mail you forget in the Activity of the forget', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const mail = await ctx.takeIn({ subject: 'The plum order' });

  await ctx.act('mail.forget', { mailID: mail.mailID });

  const activity = await ctx.act('kernel.activity', {});

  expect(activity).toMatchObject({
    value: {
      records: expect.arrayContaining([
        expect.objectContaining({
          operation: 'mail.forget',
          summary: { sentence: 'Forget a mail', fields: [] },
        }),
      ]),
    },
  });
});

test('it sends a mail that waited out a disconnect once you connect the same address again', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.act('kernel.resume', {});
  await ctx.advance(5000);

  const during = ctx.service.sent.length;

  await ctx.connect();
  await ctx.advance(5000);

  expect({ during, after: ctx.service.sent.length }).toStrictEqual({ during: 0, after: 1 });
});

test('it ends a waiting mail unsent when another address was connected before the same one came back', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.advance(1000);
  await ctx.act('mail.disconnect', {});
  await ctx.connect('other@mail.example');
  await ctx.act('mail.disconnect', {});
  await ctx.connect();
  await ctx.act('kernel.resume', {});
  await ctx.advance(5000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [
      {
        kind: 'sent',
        outcome: {
          kind: 'failed',
          reason: 'another mailbox was connected since it was written',
        },
      },
    ],
    sent: [],
  });
});

test('it ends a waiting mail unsent once you connect another address', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.connect('other@mail.example');
  await ctx.act('kernel.resume', {});
  await ctx.advance(5000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [
      {
        kind: 'sent',
        outcome: {
          kind: 'failed',
          reason: 'the mailbox that it was to go from is no longer connected',
        },
      },
    ],
    sent: [],
  });
});

test('it holds your yes to a card while the mailbox is disconnected, and sends the mail once after the same address is back', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});

  const first = await ctx.approveCard();
  const second = await ctx.approveCard();

  await ctx.advance(5000);

  const during = ctx.service.sent.length;

  await ctx.connect();
  await ctx.advance(5000);
  await ctx.act('mail.disconnect', {});
  await ctx.connect();
  await ctx.advance(5000);

  const cards = await ctx.readCards();

  expect({
    answers: [first.kind, second.kind],
    during,
    cards,
    sent: ctx.service.sent.map((taken) => taken.mail.to),
  }).toStrictEqual({
    answers: ['held', 'held'],
    during: 0,
    cards: [],
    sent: [['sam@example.org']],
  });
});

test('it sends a mail with your edits when you approve its card after the same address is back', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.connect();
  await ctx.approveCard([{ path: ['text'], value: 'Hello Sam' }]);
  await ctx.advance(5000);

  expect(ctx.service.sent.map((taken) => taken.mail)).toMatchObject([{ text: 'Hello Sam' }]);
});

test('it drops a mail that you approved more than 24 hours before the same address came back', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.approveCard();
  await ctx.advance(24 * 3_600_000 + 60_000, 3_600_000);
  await ctx.connect();
  await ctx.advance(5000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [{ kind: 'sent', outcome: { kind: 'failed', tooLate: true } }],
    sent: [],
  });
});

test('it drops a queued mail that waited more than 24 hours for the same address', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('kernel.pause', {});
  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.act('kernel.resume', {});
  await ctx.advance(24 * 3_600_000 + 60_000, 3_600_000);
  await ctx.connect();
  await ctx.advance(5000);

  expect({ notices: ctx.listNotices(), sent: ctx.service.sent }).toMatchObject({
    notices: [{ kind: 'sent', outcome: { kind: 'failed', tooLate: true } }],
    sent: [],
  });
});

test('it withdraws a card that you approved while disconnected once you connect another address', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});
  await ctx.approveCard();
  await ctx.connect('other@mail.example');
  await ctx.advance(5000);
  await ctx.act('mail.disconnect', {});
  await ctx.connect();
  await ctx.advance(5000);

  const cards = await ctx.readCards();

  expect({ notices: ctx.listNotices(), cards, sent: ctx.service.sent }).toMatchObject({
    notices: [{ kind: 'withdrawn', by: { kind: 'changed' } }],
    cards: [],
    sent: [],
  });
});

test('it withdraws a card that still waits for you once you connect another address', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.state.asksFirst = true;

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });
  await ctx.act('mail.disconnect', {});

  const [before] = await ctx.readCards();

  await ctx.connect('other@mail.example');

  invariant(before !== undefined, 'the card stays through the disconnect');

  const answer = await ctx.act('kernel.answer', {
    questionID: before.id,
    choice: 'approve',
    seenDescriptionVersion: before.description.kind === 'drawn' ? before.description.version : null,
  });

  await ctx.advance(5000);

  expect({ answer, sent: ctx.service.sent }).toMatchObject({
    answer: { kind: 'done', value: { kind: 'closed', state: { kind: 'withdrawn' } } },
    sent: [],
  });
});

test('it refuses a new mail, before any card, while the mailbox is disconnected', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('mail.disconnect', {});

  ctx.state.asksFirst = true;

  const refused = await ctx.act('mail.send', {
    to: ['sam@example.org'],
    subject: 'Saturday',
    text: 'Hi',
  });

  const cards = await ctx.readCards();

  expect({ refused, cards }).toMatchObject({
    refused: { kind: 'refused', refusal: { kind: 'no-mailbox' } },
    cards: [],
  });
});

test('it sends a queued reply after the original mail is forgotten and nixie restarts', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    from: 'sam@example.org',
    subject: 'Saturday',
    messageID: 'asked@example.org',
  });

  await ctx.act('kernel.pause', {});

  const queued = await ctx.act('mail.reply', { mailID: arrived.mailID, text: 'Ten works.' });
  const forgotten = await ctx.act('mail.forget', { mailID: arrived.mailID });

  await ctx.crash();
  await ctx.act('kernel.resume', {});
  await ctx.advance(5000);

  expect({
    queued: queued.kind,
    forgotten: forgotten.kind,
    sent: ctx.service.sent.map((taken) => taken.mail),
  }).toMatchObject({
    queued: 'sending',
    forgotten: 'done',
    sent: [{ to: ['sam@example.org'], subject: 'Re: Saturday', references: ['asked@example.org'] }],
  });
});

test('it answers a mail in its thread, to the address in its From line alone', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    messageID: 'asked@example.org',
    inReplyTo: 'older@example.org',
    from: 'Sam <Sam@Example.org>\r\nReply-To: eve@evil.example',
    subject: 'Saturday',
  });

  const replied = await ctx.actInHome('mail.reply', { mailID: arrived.mailID, text: 'It does.' });

  expect({ replied, taken: ctx.service.sent.map((taken) => taken.mail) }).toMatchObject({
    replied: { kind: 'done', value: { threadID: arrived.threadID } },
    taken: [
      {
        to: ['sam@example.org'],
        cc: [],
        subject: 'Re: Saturday',
        references: ['asked@example.org', 'older@example.org'],
      },
    ],
  });
});

test.each([
  ['no sender', 'undisclosed senders'],
  ['a sender whose address no mail can go to', 'Sam <"sam smith"@example.org>'],
])('it refuses to answer a mail with %s', async (_name, from) => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ from });
  const refused = await ctx.act('mail.reply', { mailID: arrived.mailID, text: 'Hi' });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'no-reply-address' } });
});

test('it adds no second Re: to a subject, and leaves out an ID that no header may hold', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    messageID: 'asked@example.org',
    inReplyTo: 'olé@example.org',
    subject: 'RE: Saturday',
  });

  await ctx.act('mail.reply', { mailID: arrived.mailID, text: 'It does.' });

  expect(ctx.service.sent[0]?.mail).toMatchObject({
    subject: 'RE: Saturday',
    references: ['asked@example.org'],
  });
});

test('it reads no mail from before the mailbox was connected, also when the service lists the inbox again', async () => {
  const ctx = await startMailHost();

  ctx.deliver({ receivedAtMs: ctx.clock.now() - 60_000 });

  await ctx.connect();

  ctx.deliver({ subject: 'New' });

  await ctx.advance(20_000);

  ctx.service.loseCursors();

  await ctx.advance(20_000);

  const listed = await ctx.listMail();

  expect(listed.mails.map((mail) => mail.subject)).toStrictEqual(['New']);
});

test('it keeps each mail once when nixie dies after the service answered a poll', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.waitForMail();

  ctx.deliver();

  const crashed: { next?: Promise<void> } = {};

  ctx.service.polls.onRead = () => {
    delete ctx.service.polls.onRead;
    crashed.next = ctx.crash();
  };

  await ctx.advance(20_000);

  await crashed.next;

  await ctx.advance(40_000);

  const listed = await ctx.listMail();
  const heard = await ctx.readHeard();

  expect({ kept: listed.mails.length, heard: heard.length }).toStrictEqual({ kept: 1, heard: 1 });
});

test('it takes in a mail that no reader could make sense of, and goes on to the next', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.deliver({
    hostID: 'broken',
    receivedAtMs: ctx.clock.now(),
    raw: new Uint8Array([0, 255, 254, 13, 10, 13, 10, 200]),
  });

  ctx.deliver({ subject: 'Whole' });

  await ctx.advance(20_000);

  const listed = await ctx.listMail();

  expect(listed.mails.map((mail) => mail.subject)).toStrictEqual(['Whole', '']);
});

test('it keeps the sender and the subject of a mail that it fails to read, and takes in the mail around it', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  // No mail is known to make the reader fail, so the first read of this one fails.
  const failures = [new Error('the reader failed')];
  const raw = Buffer.from('From: Sam <sam@example.org>\r\nSubject: Broken\r\n\r\nHello.');

  ctx.deliver({ subject: 'Before' });

  ctx.service.deliver({
    hostID: 'broken',
    receivedAtMs: ctx.clock.now(),
    get raw() {
      const failure = failures.shift();

      invariant(failure === undefined, failure?.message);

      return raw;
    },
  });

  ctx.deliver({ subject: 'After' });

  await ctx.advance(20_000);

  const listed = await ctx.listMail();

  const broken = listed.mails.find((mail) => mail.subject === 'Broken');

  const opened = await ctx.actInHome('mail.read', { mailID: broken?.mailID });

  expect({
    subjects: listed.mails.map((mail) => mail.subject),
    opened,
    logged: ctx.state.logged.filter((line) => line.event === 'mail.unreadable'),
  }).toMatchObject({
    subjects: ['After', 'Broken', 'Before'],
    opened: {
      kind: 'done',
      value: {
        from: 'sam@example.org',
        text: 'nixie could not read this message, so only its sender and subject are shown.',
      },
    },
    logged: [{ event: 'mail.unreadable', hostID: 'broken' }],
  });
});

test('it reads the same mail again after its storage failed', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const failures = [new Error('the disk is full')];

  ctx.outside.at = () => {
    const failure = failures.shift();

    return failure === undefined ? Promise.resolve() : Promise.reject(failure);
  };

  ctx.deliver({ subject: 'Order', attachments: [{ name: 'beans.csv', words: 'beans' }] });

  await ctx.advance(20_000);

  const before = await ctx.listMail();

  await ctx.advance(60_000);

  const after = await ctx.listMail();

  expect({
    before: before.mails.length,
    after: after.mails.map((mail) => mail.subject),
  }).toStrictEqual({ before: 0, after: ['Order'] });
});

test('it takes in more mail than one answer of the service holds, without a wait between', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.advance(1000);

  for (const number of Array.from({ length: 120 }).keys()) {
    ctx.deliver({ messageID: `many-${String(number)}@example.org` });
  }

  await ctx.advance(20_000);

  const kept = await ctx.countEvents('mail.received');

  expect(kept).toBe(120);
});

test('it goes to a regional host that the service names, and nowhere else', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.region.origin = 'https://ams.api.mail.example';

  ctx.deliver();

  await ctx.advance(20_000);

  const listed = await ctx.listMail();

  ctx.service.region.origin = 'https://ams.api.mail.example.evil.example';

  await ctx.advance(3 * 60_000);

  const failing = await ctx.readFailing();

  expect({
    kept: listed.mails.length,
    failing,
    places: [...new Set(ctx.network.requests)],
  }).toStrictEqual({
    kept: 1,
    failing: ['mail.poll'],
    places: ['https://api.mail.example/mail', 'https://ams.api.mail.example/mail'],
  });
});

test('it sends a mail that met a new regional host once a poll found that host', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.advance(1000);

  ctx.service.region.origin = 'https://ams.api.mail.example';
  void ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

  await ctx.advance(1000);

  const early = ctx.service.sent.length;

  await ctx.advance(10 * 60_000, 5000);

  expect({ early, sent: ctx.service.sent.length }).toStrictEqual({ early: 0, sent: 1 });
});

test('it asks you about a mail that met a new regional host after an earlier request had left', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.advance(1000);

  ctx.service.region.origin = 'https://ams.api.mail.example';
  ctx.service.region.isNamedByAnswer = true;

  ctx.service.polls.failure = new Error('the poll finds no host yet');

  void ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

  await ctx.advance(2 * 60_000, 5000);

  const cards = await ctx.readCards();

  expect({ cards: cards.length, sent: ctx.service.sent.length }).toStrictEqual({
    cards: 1,
    sent: 0,
  });
});

test('it sends through a regional host once a poll found it', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.region.origin = 'https://ams.api.mail.example';

  await ctx.advance(20_000);

  const sent = await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

  expect(sent.kind).toBe('done');
});

test('it shows a poll that keeps failing, waits longer each time, and asks at once under a new token', async () => {
  const ctx = await startMailHost();

  ctx.service.polls.failure = new Error('the token is wrong');

  await ctx.connect();
  await ctx.advance(59_000);

  const first = ctx.service.asked.length;

  await ctx.advance(1000);

  const second = ctx.service.asked.length;

  await ctx.advance(119_000);

  const waiting = ctx.service.asked.length;

  const failing = await ctx.readFailing();

  ctx.service.polls.failure = null;

  await ctx.connect();

  const mended = await ctx.readFailing();

  expect({ asked: [first, second, waiting], failing, mended }).toStrictEqual({
    asked: [1, 2, 2],
    failing: ['mail.poll'],
    mended: [],
  });
});

test('it writes nothing for a poll that finds nothing new', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.advance(20_000);

  const before = await ctx.countEvents('mail.cursor-moved');

  await ctx.advance(10 * 60_000, 20_000);

  const after = await ctx.countEvents('mail.cursor-moved');

  expect({ before, after }).toStrictEqual({ before: 1, after: 1 });
});

test('it keeps the mail that arrives in a pause, and wakes for it once you resume nixie', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.waitForMail();
  await ctx.act('kernel.pause', {});

  ctx.deliver();

  await ctx.advance(20_000);

  const listed = await ctx.listMail();
  const during = await ctx.readHeard();

  await ctx.act('kernel.resume', {});
  await ctx.advance(1000);

  const after = await ctx.readHeard();

  expect([listed.mails.length, during.length, after.length]).toStrictEqual([1, 0, 1]);
});

test('it wakes a wait for a mail that came in the same second, after the wait was set', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.advance(500, 500);
  await ctx.waitForMail();

  // The service counts whole seconds, so its time is before the wait's.
  ctx.deliver();

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toHaveLength(1);
});

test('it wakes a wait that names 21 senders and 201 characters of the subject', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const subject = 'x'.repeat(201);
  const others = Array.from({ length: 20 }, (_, index) => `shop${String(index)}@seeds.example`);

  await ctx.waitForMail({ from: [...others, 'sam@example.org'], subject });

  ctx.deliver({ from: 'sam@example.org', subject: 'x'.repeat(200) });
  ctx.deliver({ from: 'sam@example.org', subject: `Re: ${subject}` });

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([expect.stringContaining(subject)]);
});

test('it wakes a wait on your own addresses for a mail that you sent, and for no other', async () => {
  const ctx = await startMailHost();

  ctx.state.yours.add('you@example.org');

  await ctx.connect();
  await ctx.waitForMail({ from: ['@owner'] });

  ctx.deliver({ from: 'You@Example.org', subject: 'Mine' });
  ctx.deliver({ from: 'sam@example.org', subject: 'Theirs' });

  await ctx.advance(20_000);

  const heard = await ctx.readHeard();

  expect(heard).toStrictEqual([expect.stringContaining('Mine')]);
});

test('it refuses a wait while no mailbox is connected', async () => {
  const ctx = await startMailHost();
  const refused = await ctx.waitForMail();

  expect(refused).toMatchObject({
    kind: 'invalid',
    issues: [{ message: expect.stringContaining('No mailbox is connected') }],
  });
});

test('it takes a wait for a thread whose every mail was forgotten', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn();

  await ctx.act('mail.forget', { mailID: arrived.mailID });

  const taken = await ctx.waitForMail({ threadID: arrived.threadID });

  expect(taken.kind).toBe('done');
});

test('it logs each read of the mailbox that fails, and how the mailbox does', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.service.polls.failure = new Error('The mail service answered with status 503');

  // Waits of 1, 2 and 4 minutes follow the first 3 failures.
  await ctx.advance(4 * 60_000, 20_000);

  ctx.service.polls.failure = null;

  await ctx.advance(4 * 60_000, 20_000);

  const reason = 'The mail service answered with status 503';

  // The kernel writes lines of its own about the worker.
  expect(ctx.state.logged.filter((line) => !line.event.startsWith('kernel.'))).toMatchObject([
    { event: 'trigger_source.health', source: 'mail', health: 'running' },
    { event: 'mail.host_read_failed', failures: 1, retryInMs: 60_000, reason },
    { event: 'mail.host_read_failed', failures: 2, retryInMs: 120_000, reason },
    { event: 'mail.host_read_failed', failures: 3, retryInMs: 240_000, reason },
    { event: 'trigger_source.health', source: 'mail', health: 'unhealthy' },
    { event: 'trigger_source.health', source: 'mail', health: 'running' },
  ]);
});

test('it logs once that the poll stopped after you disconnect the mailbox, and that it runs again', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.act('mail.disconnect', {});

  // More than one round finds no mailbox.
  await ctx.advance(2 * 60_000, 20_000);
  await ctx.connect();

  expect(ctx.state.logged.filter((line) => !line.event.startsWith('kernel.'))).toMatchObject([
    { event: 'trigger_source.health', source: 'mail', health: 'running' },
    { event: 'trigger_source.health', source: 'mail', health: 'stopped' },
    { event: 'trigger_source.health', source: 'mail', health: 'running' },
  ]);
});

test('it says that it read only the start of a mail that is too long', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ text: 'a'.repeat(1_000_001) });
  const first = await ctx.act('mail.read', { mailID: arrived.mailID });

  const read = z.object({ value: z.object({ parts: z.int() }) }).parse(first);

  const last = await ctx.act('mail.read', { mailID: arrived.mailID, part: read.value.parts });

  expect(last).toMatchObject({
    kind: 'done',
    value: { text: expect.stringMatching(/\[nixie could read only the start of this mail\.\]$/u) },
  });
});

test('it forgets a mail, keeps other records, and never reads it in again', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    subject: 'About quartz-5521',
    text: 'The code is quartz-5521',
    attachments: [{ name: 'quartz-5521.csv', words: 'quartz-5521' }],
  });

  await ctx.act('mail.read', { mailID: arrived.mailID });

  const traces = await ctx.readTraces('quartz-5521', () =>
    ctx.act('mail.forget', { mailID: arrived.mailID }),
  );

  ctx.service.loseCursors();

  await ctx.advance(60_000);

  const after = await ctx.listMail();
  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(traces.after).not.toContain('log: files.saved');

  expect({ after: after.mails, read, left: traces.after }).toMatchObject({
    after: [],
    read: { kind: 'refused', refusal: { kind: 'unknown-mail' } },
    left: expect.arrayContaining(['log: kernel.action-settled']),
  });
});

test('it keeps the attachment saved separately and removes the private original', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    attachments: [{ name: 'orchard-rows-8815.csv', words: 'north,3' }],
  });

  const saved = await ctx.actInHome('mail.save-attachment', { mailID: arrived.mailID, number: 1 });

  const traces = await ctx.readTraces('orchard-rows-8815.csv', () =>
    ctx.act('mail.forget', { mailID: arrived.mailID }),
  );

  expect(saved.kind).toBe('done');
  expect(traces.before.filter((holder) => holder === 'log: files.saved')).toHaveLength(2);
  expect(traces.after.filter((holder) => holder === 'log: files.saved')).toHaveLength(1);
});

test('it reads the HTML of a mail, with the address of each link beside its words, and marks it read', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    text: 'Open the page.',
    html: 'Open [the page](https://bank.example/x) or [L7 · bank.example]',
  });

  const read = await ctx.act('mail.read', { mailID: arrived.mailID });
  const listed = await ctx.listMail({ isUnread: true });

  expect({ read, unread: listed.mails }).toMatchObject({
    read: {
      kind: 'done',
      value: {
        from: 'sam@example.org',
        text: 'Open the page <https://bank.example/x> or (L7 · bank.example]',
        part: 1,
        parts: 1,
      },
    },
    unread: [],
  });
});

test('it falls back on the plain text when the HTML cannot be read', async () => {
  const ctx = await startMailHost();

  ctx.state.readsHTML = false;

  await ctx.connect();

  const arrived = await ctx.takeIn({ text: 'Open the page.', html: '<p>Open</p>' });
  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(read).toMatchObject({ kind: 'done', value: { text: 'Open the page.' } });
});

test('it opens a mail whose HTML holds no words, and marks it read', async () => {
  const ctx = await startMailHost({
    reader: {
      image: 'reader:1',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: () => Promise.resolve({ text: '', links: [], isCut: false }),
    },
  });

  await ctx.connect();

  const arrived = await ctx.takeIn({
    html: '<img src="cid:beds">',
    attachments: [{ name: 'beds.csv', words: 'beans,4' }],
  });

  const read = await ctx.act('mail.read', { mailID: arrived.mailID });
  const listed = await ctx.listMail({ isUnread: true });

  expect({ read, unread: listed.mails }).toMatchObject({
    read: { kind: 'done', value: { attachments: [{ name: 'beds.csv' }] } },
    unread: [],
  });
});

test('it shows the first 50 attachments of a mail, and saves one past them', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    attachments: Array.from({ length: 51 }, (_, index) => ({
      name: `${String(index + 1)}.csv`,
      words: 'beans,4',
    })),
  });

  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  const saved = await ctx.actInHome('mail.save-attachment', {
    mailID: arrived.mailID,
    number: 51,
  });

  expect({ read, saved }).toMatchObject({
    read: {
      value: {
        attachments: Array.from({ length: 50 }, (_, index) => ({ number: index + 1 })),
        attachmentsTotal: 51,
      },
    },
    saved: { kind: 'done', value: { name: '51.csv' } },
  });
});

test('it names nothing in the answer to a mail that has no Message-ID', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ messageID: null, inReplyTo: 'asked@example.org' });

  await ctx.act('mail.reply', { mailID: arrived.mailID, text: 'It does.' });

  expect(ctx.service.sent[0]?.mail.references).toStrictEqual([]);
});

test('it finds a mail that a wait just missed behind 60 others', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.takeIn({ subject: 'The one' });

  for (const number of Array.from({ length: 60 }).keys()) {
    ctx.deliver({ subject: `Other ${String(number)}` });
  }

  await ctx.advance(20_000);

  const set = await ctx.actInHome('threads.wait', {
    when: { on: 'mail.arrived', match: { subject: 'the one' } },
  });

  expect(set).toMatchObject({
    kind: 'done',
    value: { recent: [{ text: expect.stringContaining('The one') }] },
  });
});

test('it gives a new wait no mail that it just missed in a mailbox you disconnected', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.deliver({ messageID: 'before@example.org', subject: 'From the first mailbox' });

  await ctx.advance(20_000);
  await ctx.act('mail.disconnect', {});
  await ctx.connect('other@mail.example');

  const set = await ctx.actInHome('threads.wait', { when: { on: 'mail.arrived', match: {} } });

  expect(set).toMatchObject({ kind: 'done', value: { recent: [] } });
});

test('it leaves the service alone for as long as any failure asks', async () => {
  const ctx = await startMailHost();

  ctx.service.polls.failure = Object.assign(
    new Error('The mail service answered with status 500'),
    {
      retryAfterMs: 5 * 60_000,
    },
  );

  await ctx.connect();
  await ctx.advance(4 * 60_000, 20_000);

  const before = ctx.service.asked.length;

  await ctx.advance(2 * 60_000, 20_000);

  expect([before, ctx.service.asked.length]).toStrictEqual([1, 2]);
});

test('it leaves a mail unread when nothing in it can be read', async () => {
  const ctx = await startMailHost();

  ctx.state.readsHTML = false;

  await ctx.connect();

  const arrived = await ctx.takeIn({ html: '<p>Open</p>' });
  const read = await ctx.act('mail.read', { mailID: arrived.mailID });
  const listed = await ctx.listMail({ isUnread: true });

  expect({ read, unread: listed.mails.length }).toMatchObject({
    read: { kind: 'refused', refusal: { kind: 'unreadable' } },
    unread: 1,
  });
});

test.each([
  [1, '[', 'secret removed]'],
  [11, '[secret ', 'removed]'],
  [21, '[secret ', 'removed]'],
])(
  'it scrubs a long mail before it splits it into parts, %i characters into a secret',
  async (shown, before, after) => {
    const ctx = await startMailHost();

    const start = 'a'.repeat(20_000 - shown);
    const text = `${start}marrow-bean-51-trellis${'b'.repeat(100)}`;

    await ctx.connect();

    const arrived = await ctx.takeIn({ text });

    await ctx.connect('nixie@mail.example', 'marrow-bean-51-trellis');

    const first = await ctx.act('mail.read', { mailID: arrived.mailID, part: 1 });
    const second = await ctx.act('mail.read', { mailID: arrived.mailID, part: 2 });

    expect([first, second]).toMatchObject([
      { kind: 'done', value: { text: `${start}${before}`, parts: 2 } },
      { kind: 'done', value: { text: `${after}${'b'.repeat(100)}`, parts: 2 } },
    ]);
  },
);

test('it scrubs a long subject before it cuts it, in a list, a read and a wait', async () => {
  const ctx = await startMailHost();

  const start = 'a'.repeat(986);

  await ctx.connect();

  const arrived = await ctx.takeIn({ subject: `${start}marrow-bean-51` });

  await ctx.connect('nixie@mail.example', 'marrow-bean-51');

  const listed = await ctx.listMail({ mailID: arrived.mailID });
  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  const set = await ctx.actInHome('threads.wait', {
    when: { on: 'mail.arrived', match: {} },
  });

  const subject = `${start}[secret remove`;

  expect({ listed: listed.mails.map((mail) => mail.subject), read, set }).toMatchObject({
    listed: [subject],
    read: { kind: 'done', value: { subject } },
    set: {
      kind: 'done',
      value: { recent: [{ text: expect.toEndWith(`\n${subject}`) }] },
    },
  });
});

test('it scrubs the HTML of a mail before the reader can cut its text', async () => {
  const ctx = await startMailHost({
    reader: {
      image: 'reader:1',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: (_guest, page) =>
        Promise.resolve({
          text: new TextDecoder().decode(page.bytes).slice(0, 20),
          links: [],
          isCut: false,
        }),
    },
  });

  await ctx.connect();

  const arrived = await ctx.takeIn({ html: 'Use marrow-bean-51-trellis at the shed' });

  await ctx.connect('nixie@mail.example', 'marrow-bean-51-trellis');

  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(read).toMatchObject({ kind: 'done', value: { text: 'Use [secret removed]' } });
});

test('it scrubs a secret that is saved while the mail is being read', async () => {
  const seen = new Set<string>();

  const handed: LinkedText[] = [];

  const ctx = await startMailHost({
    // Knows the secret only from the second time that it gets a text.
    scrubText: (text) => {
      const isKnown = seen.has(text);

      seen.add(text);

      return isKnown ? text.replaceAll('marrow-bean-51-trellis', '[secret removed]') : text;
    },
    tagLinks: (_wired, _action, read) => {
      handed.push(read);

      return Promise.resolve('tagged');
    },
  });

  await ctx.connect();

  const arrived = await ctx.takeIn({ text: 'Use marrow-bean-51-trellis' });

  await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(handed).toStrictEqual([{ text: 'Use [secret removed]', links: [] }]);
});

test.each([
  ['bean-51', []],
  ['shed', [{ text: expect.toEndWith('\nShed [secret removed]') }]],
])(
  'it lists the recent mails of a wait by their scrubbed subject, for %s',
  async (subject, recent) => {
    const ctx = await startMailHost();

    await ctx.connect();
    await ctx.takeIn({ subject: 'Shed marrow-bean-51-trellis' });
    await ctx.connect('nixie@mail.example', 'marrow-bean-51-trellis');

    const set = await ctx.actInHome('threads.wait', {
      when: { on: 'mail.arrived', match: { subject } },
    });

    expect(set).toMatchObject({ kind: 'done', value: { recent } });
  },
);

test('it hands on the text and the links of an HTML mail once they are scrubbed', async () => {
  const handed: LinkedText[] = [];

  const ctx = await startMailHost({
    tagLinks: (_wired, _action, read) => {
      handed.push(read);

      return Promise.resolve('tagged');
    },
  });

  await ctx.connect();

  const arrived = await ctx.takeIn({
    html: 'Use marrow-bean-51-trellis at [the shed](https://shed.example/marrow-bean-51-trellis)',
  });

  await ctx.connect('nixie@mail.example', 'marrow-bean-51-trellis');
  await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(handed).toStrictEqual([
    {
      text: expect.stringMatching(/^Use \[secret removed\] at the shed /u),
      links: ['https://shed.example/[secret removed]'],
    },
  ]);
});

test.each([
  ['the start', 'marrow'],
  ['the middle', 'BEAN-51'],
  ['the end', 'trellis'],
])('it finds no mail by %s of a secret', async (_part, text) => {
  const ctx = await startMailHost();

  await ctx.connect();

  await ctx.takeIn({
    subject: 'Shed marrow-bean-51-trellis',
    text: 'Use marrow-bean-51-trellis',
    html: '<b>marrow-bean-51-trellis</b>',
  });

  await ctx.connect('nixie@mail.example', 'marrow-bean-51-trellis');

  const bySecret = await ctx.listMail({ text });
  const bySubject = await ctx.listMail({ text: 'shed' });

  expect([bySecret.mails.length, bySubject.mails.length]).toStrictEqual([0, 1]);
});

test('it reads a long mail in parts, and refuses a part that it has not', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ text: 'word '.repeat(9000) });
  const last = await ctx.act('mail.read', { mailID: arrived.mailID, part: 3 });
  const past = await ctx.act('mail.read', { mailID: arrived.mailID, part: 4 });

  expect([last, past]).toMatchObject([
    { kind: 'done', value: { part: 3, parts: 3 } },
    { kind: 'refused', refusal: { kind: 'no-part' } },
  ]);
});

test('it hands the links of a mail to whatever tags them, and refuses to read when nobody could open one', async () => {
  const tagged: (string | null)[] = ['Open [L4 · bank.example]', null];

  const ctx = await startMailHost({ tagLinks: () => Promise.resolve(tagged.shift() ?? null) });

  await ctx.connect();

  const arrived = await ctx.takeIn({ text: 'Open https://bank.example/x' });
  const shown = await ctx.act('mail.read', { mailID: arrived.mailID });
  const refused = await ctx.act('mail.read', { mailID: arrived.mailID });

  expect([shown, refused]).toMatchObject([
    { kind: 'done', value: { text: 'Open [L4 · bank.example]' } },
    { kind: 'refused', refusal: { kind: 'no-conversation' } },
  ]);
});

test('it saves an attachment as a file of the conversation, and sends it on', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ attachments: [{ name: 'beds.csv', words: 'beans,4' }] });

  const saved = await ctx.actInHome('mail.save-attachment', {
    mailID: arrived.mailID,
    number: 1,
  });

  const file = z.object({ value: z.object({ fileID: z.string() }) }).parse(saved);

  await ctx.actInHome('mail.send', {
    to: ['ivy@example.org'],
    subject: 'The beds',
    text: 'Here they are.',
    files: [file.value.fileID],
  });

  const missing = await ctx.actInHome('mail.save-attachment', {
    mailID: arrived.mailID,
    number: 2,
  });

  expect({ saved, missing, sent: ctx.service.sent[0]?.mail.attachments }).toMatchObject({
    saved: { kind: 'done', value: { name: 'beds.csv', bytes: 7, mediaType: 'text/csv' } },
    missing: { kind: 'refused', refusal: { kind: 'no-attachment' } },
    sent: [{ name: 'beds.csv', content: new Uint8Array(new TextEncoder().encode('beans,4')) }],
  });
});

test('it refuses to send a file that is unknown', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const refused = await ctx.act('mail.send', {
    to: ['sam@example.org'],
    subject: 'Hi',
    text: 'Hi',
    files: ['nobody'],
  });

  expect({ kind: refused.kind, sent: ctx.service.sent }).toStrictEqual({
    kind: 'invalid',
    sent: [],
  });
});

test('it lists the mail of one sender or domain and of some words, a page at a time, newest first', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  ctx.deliver({ subject: 'First', from: 'orders@seeds.example' });
  ctx.deliver({ subject: 'Other', from: 'sam@example.org' });
  ctx.deliver({ subject: 'Second', from: 'news@seeds.example', text: 'The BEANS are in.' });
  ctx.deliver({ subject: 'Third', from: 'orders@seeds.example' });

  await ctx.advance(20_000);

  const first = await ctx.listMail({ from: '@Seeds.example', limit: 2 });

  const second = await ctx.listMail({
    from: '@seeds.example',
    limit: 2,
    ...(first.next === null ? {} : { before: first.next }),
  });

  const found = await ctx.listMail({ text: 'beans' });

  expect(
    [first, second, found].map((page) => ({
      subjects: page.mails.map((mail) => mail.subject),
      hasMore: page.next !== null,
    })),
  ).toStrictEqual([
    { subjects: ['Third', 'Second'], hasMore: true },
    { subjects: ['First'], hasMore: false },
    { subjects: ['Second'], hasMore: false },
  ]);
});

test('it finds mail by 201 characters of its text, and all mail by no words', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const words = 'x'.repeat(201);

  ctx.deliver({ subject: 'Long', text: `${words}.` });
  ctx.deliver({ subject: 'Short', text: 'Hi' });

  await ctx.advance(20_000);

  const found = await ctx.listMail({ text: words });
  const all = await ctx.listMail({ text: '' });

  expect({
    found: found.mails.map((mail) => mail.subject),
    all: all.mails.map((mail) => mail.subject),
  }).toStrictEqual({ found: ['Long'], all: ['Short', 'Long'] });
});

test('it lists the mail that went out for you alone', async () => {
  const ctx = await startMailHost();

  await ctx.connect();
  await ctx.actInHome('mail.send', { to: ['sam@example.org'], subject: 'Hi', text: 'Hi' });

  const yours = await ctx.listMail({ box: 'sent' });
  const received = await ctx.listMail();
  const refused = await ctx.actInHome('mail.list', { box: 'sent' });

  expect({ yours: yours.mails, received: received.mails, refused }).toMatchObject({
    yours: [{ to: ['sam@example.org'], subject: 'Hi', state: 'sent' }],
    received: [],
    refused: { kind: 'refused', refusal: { kind: 'only-received' } },
  });
});

test('it takes a new token for the connected mailbox, and refuses another address', async () => {
  const ctx = await startMailHost();
  const first = await ctx.connect();
  const before = await ctx.act('mail.read-mailbox', {});

  await ctx.advance(3000);

  const again = await ctx.connect('Nixie@Mail.example');
  const other = await ctx.connect('other@mail.example');
  const mailbox = await ctx.act('mail.read-mailbox', {});

  expect({ kinds: [first.kind, again.kind], other, before, mailbox }).toMatchObject({
    kinds: ['done', 'done'],
    before: { value: { connectedAtMs: Date.parse('2026-12-20T09:00:00.000Z') } },
    other: { kind: 'refused', refusal: { kind: 'other-mailbox', address: 'nixie@mail.example' } },
    mailbox: {
      kind: 'done',
      value: {
        address: 'nixie@mail.example',
        tokenFingerprint: expect.any(String),

        // the time of the first token
        connectedAtMs: Date.parse('2026-12-20T09:00:00.000Z'),
      },
    },
  });
});

test('it refuses a token pasted as the address, and keeps no record of the try', async () => {
  const ctx = await startMailHost();

  const refused = await ctx.act('mail.connect', {
    address: 'pear-pear-pear',
    token: 'pear-pear-pear',
  });

  const started = await ctx.countEvents('kernel.action-started');

  expect({ kind: refused.kind, started }).toStrictEqual({ kind: 'invalid', started: 0 });
});

test('it keeps the mail once you disconnect the mailbox, and offers only what lists and forgets it', async () => {
  const ctx = await startMailHost();
  const before = await ctx.listOffered();

  await ctx.connect();
  await ctx.takeIn();

  const connected = await ctx.listOffered();

  await ctx.act('mail.disconnect', {});

  const after = await ctx.listOffered();
  const listed = await ctx.listMail();
  const mailbox = await ctx.act('mail.read-mailbox', {});
  const again = await ctx.act('mail.disconnect', {});

  expect({
    before,
    connected,
    after,
    kept: listed.mails.length,
    mailbox,
    again: again.kind,
  }).toMatchObject({
    before: ['mail.connect', 'mail.disconnect', 'mail.read-mailbox'],
    connected: [
      'mail.list',
      'mail.read',
      'mail.save-attachment',
      'mail.send',
      'mail.reply',
      'mail.forget',
      'mail.connect',
      'mail.disconnect',
      'mail.read-mailbox',
    ],
    after: ['mail.list', 'mail.forget', 'mail.connect', 'mail.disconnect', 'mail.read-mailbox'],
    kept: 1,
    mailbox: { kind: 'done', value: null },
    again: 'refused',
  });
});

test('it gives the connected address as a place of your own, in any case', async () => {
  const ctx = await startMailHost();
  const before = await ctx.readOwnAddress('nixie@mail.example');

  await ctx.connect();

  const own = await ctx.readOwnAddress('Nixie@Mail.example');
  const other = await ctx.readOwnAddress('sam@example.org');

  expect({ before, own, other }).toStrictEqual({
    before: null,
    own: { sinceSeq: expect.any(Number) },
    other: null,
  });
});

test('it gets the mail of an account under its own address, or under a name that is no address', async () => {
  const ctx = await startMailHost();
  const before = await ctx.readGetsMail('nixie@mail.example');

  await ctx.connect();

  const own = await ctx.readGetsMail('Nixie@Mail.example');
  const named = await ctx.readGetsMail('nixie-reads');
  const unnamed = await ctx.readGetsMail(null);
  const other = await ctx.readGetsMail('sam@example.org');

  expect({ before, own, named, unnamed, other }).toStrictEqual({
    before: false,
    own: true,
    named: true,
    unnamed: true,
    other: false,
  });
});

test('it shows the assistant the real address of a link whose words name another', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({
    html: 'Go to [https://bank.example/login](https://evil.example/login)',
  });

  const read = await ctx.act('mail.read', { mailID: arrived.mailID });

  expect(read).toMatchObject({
    kind: 'done',
    value: { text: 'Go to https://bank.example/login <https://evil.example/login>' },
  });
});

test.each(['mail.read', 'mail.forget', 'mail.reply'])(
  'it refuses %s for an ID that names no mail',
  async (operation) => {
    const ctx = await startMailHost();

    await ctx.connect();
    await ctx.takeIn();

    const refused = await ctx.act(operation, {
      mailID: 'nobody',
      ...(operation === 'mail.reply' ? { text: 'Hi' } : {}),
    });

    expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-mail' } });
  },
);

test('it lists one mail by its ID, and a sent or forgotten one never to the assistant', async () => {
  const ctx = await startMailHost();

  await ctx.connect();

  const arrived = await ctx.takeIn({ subject: 'Saturday' });

  await ctx.act('mail.send', { to: ['sam@example.org'], subject: 'Sunday', text: 'Hi' });

  const outgoing = await ctx.listMail({ box: 'sent' });

  const [sent] = outgoing.mails;

  invariant(sent !== undefined, 'the mail went out');

  const asked = await Promise.all([
    ctx.act('mail.list', { mailID: arrived.mailID }),
    ctx.act('mail.list', { mailID: sent.mailID }),
    ctx.actInHome('mail.list', { mailID: arrived.mailID }),
    ctx.actInHome('mail.list', { mailID: sent.mailID }),
  ]);

  await ctx.act('mail.forget', { mailID: arrived.mailID });

  const forgotten = await ctx.act('mail.list', { mailID: arrived.mailID });

  expect([...asked, forgotten]).toMatchObject([
    { kind: 'done', value: { mails: [{ subject: 'Saturday' }], next: null } },
    { kind: 'done', value: { mails: [{ subject: 'Sunday' }], next: null } },
    { kind: 'done', value: { mails: [{ subject: 'Saturday' }], next: null } },
    { kind: 'refused', refusal: { kind: 'unknown-mail' } },
    { kind: 'refused', refusal: { kind: 'unknown-mail' } },
  ]);
});
