import { expect, test } from 'bun:test';
import { buildGmailSendFields } from './build-gmail-send-fields';

function setupTest() {
  const card = {
    from: 'me@example.test',
    to: 'sam@example.org',
    cc: '',
    bcc: 'lee@example.org',
    subject: 'Q3 numbers',
    files: 'q3.csv (1.0 KiB)',
  };

  return { card };
}

test('it words the card of a send with every recipient, Bcc included', () => {
  const ctx = setupTest();

  expect(buildGmailSendFields('gmail.send', ctx.card, new Map(), {})).toStrictEqual({
    status: 'fields',
    fields: {
      from: 'me@example.test',
      to: 'sam@example.org',
      bcc: 'lee@example.org',
      subject: 'Q3 numbers',
      files: 'q3.csv (1.0 KiB)',
    },
    sentence:
      'Send an email from me@example.test to sam@example.org, lee@example.org: "Q3 numbers"',
    approveLabel: 'Send email',
    hiddenFields: ['html'],
    mailEdit: { subject: true },
  });
});

test('it words the card of a reply with the message it answers', () => {
  expect(
    buildGmailSendFields(
      'gmail.reply',
      {
        from: 'me@example.test',
        to: 'sam@example.org',
        replyTo: 'sam@example.org',
        subject: 'Re: Q3 numbers',
        inReplyTo: 'Sam Lee, 12 Nov 2026, "Q3 numbers"',
      },
      new Map(),
      {},
    ),
  ).toStrictEqual({
    status: 'fields',
    fields: {
      from: 'me@example.test',
      to: 'sam@example.org',
      subject: 'Re: Q3 numbers',
      inReplyTo: 'Sam Lee, 12 Nov 2026, "Q3 numbers"',
    },
    sentence: 'Reply to sam@example.org from me@example.test: "Re: Q3 numbers"',
    approveLabel: 'Send reply',
    hiddenFields: ['html'],
    mailEdit: { subject: false },
  });
});

test('it shows the HTML body of a send from its input in a frame and keeps its markup off the fields', () => {
  const ctx = setupTest();

  expect(
    buildGmailSendFields('gmail.send', ctx.card, new Map(), { html: '<p>Hi Sam</p>' }),
  ).toMatchObject({ html: '<p>Hi Sam</p>', hiddenFields: ['html'] });
});

test('it shows the subject and no HTML of a send as its input holds them, so a reopened edit shows what is queued', () => {
  const ctx = setupTest();

  const card = buildGmailSendFields(
    'gmail.send',
    { ...ctx.card, html: '<p>Hi Sam</p>' },
    new Map(),
    { subject: 'Q3 revised', text: 'Hello Sam.' },
  );

  expect([card, card.status === 'fields' ? card.html : null]).toStrictEqual([
    expect.objectContaining({ fields: expect.objectContaining({ subject: 'Q3 revised' }) }),
    undefined,
  ]);
});

test('it shows the HTML body of a sent draft from its card', () => {
  const ctx = setupTest();

  expect(
    buildGmailSendFields('gmail.send_draft', { ...ctx.card, html: '<p>Hi Sam</p>' }, new Map(), {
      draft: 'k3x9m2p7qa.r-1',
    }),
  ).toMatchObject({ html: '<p>Hi Sam</p>' });
});

test('it offers no edit on the card of a sent draft', () => {
  const ctx = setupTest();

  expect(buildGmailSendFields('gmail.send_draft', ctx.card, new Map(), {})).not.toHaveProperty(
    'mailEdit',
  );
});

test('it words the card of a sent draft with its whole text', () => {
  const ctx = setupTest();

  expect(
    buildGmailSendFields(
      'gmail.send_draft',
      {
        ...ctx.card,
        bcc: '',
        text: 'Hi Sam,\nthe numbers.',
      },
      new Map(),
      {},
    ),
  ).toMatchObject({
    fields: { text: 'Hi Sam,\nthe numbers.' },
    sentence: 'Send a draft from me@example.test to sam@example.org: "Q3 numbers"',
    approveLabel: 'Send email',
  });
});

test('it puts each recipient beside its permission, and no permission where none covers it', () => {
  const ctx = setupTest();

  const card = buildGmailSendFields(
    'gmail.send',
    { ...ctx.card, to: 'sam@example.org, kim@example.org', bcc: 'lee@example.org' },
    new Map([
      ['sam@example.org', 'reply_target'],
      ['kim@example.org', null],
      ['lee@example.org', 'owner'],
    ]),
    {},
  );

  expect(card).toMatchObject({
    fields: {
      to: 'sam@example.org (reply target), kim@example.org (no permission)',
      bcc: 'lee@example.org (you)',
    },
  });
});
