import { expect, test } from 'bun:test';
import { buildEditedMailInput } from './build-edited-mail-input';

function setupTest() {
  const send = {
    to: ['sam@example.org'],
    subject: 'Q3 numbers',
    text: 'Hi Sam.',
    html: '<p>Hi Sam.</p>',
    connection: 'k3x9m2p7qa',
  };

  const reply = {
    message: 'k3x9m2p7qa.18c2f9e7a1b3d4c5',
    text: 'Thanks.',
    html: '<p>Thanks.</p>',
    connection: 'k3x9m2p7qa',
  };

  return { send, reply };
}

test('it replaces the subject and the text of a send, drops its HTML and marks it edited', () => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({
      tool: 'gmail.send',
      input: ctx.send,
      mail: { subject: 'Q3 revised', text: 'Hello Sam.' },
    }),
  ).toStrictEqual({
    status: 'edited',
    input: {
      to: ['sam@example.org'],
      subject: 'Q3 revised',
      text: 'Hello Sam.',
      connection: 'k3x9m2p7qa',
      edited: { subject: true, text: true },
    },
  });
});

test('it keeps the HTML of a send when only the subject changes', () => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({ tool: 'gmail.send', input: ctx.send, mail: { subject: 'Q3 revised' } }),
  ).toStrictEqual({
    status: 'edited',
    input: { ...ctx.send, subject: 'Q3 revised', edited: { subject: true, text: false } },
  });
});

test('it treats an edit that equals the send as no edit', () => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({
      tool: 'gmail.send',
      input: ctx.send,
      mail: { subject: 'Q3 numbers', text: 'Hi Sam.' },
    }),
  ).toStrictEqual({ status: 'unchanged' });
});

test.each([
  { name: 'an empty text', mail: { text: '' } },
  { name: 'a text over 100,000 characters', mail: { text: 'x'.repeat(100_001) } },
  { name: 'an empty subject', mail: { subject: '' } },
  { name: 'a subject over 989 characters', mail: { subject: 'x'.repeat(990) } },
])('it refuses the edit of a send to $name', (row) => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({ tool: 'gmail.send', input: ctx.send, mail: row.mail }),
  ).toStrictEqual({
    status: 'refused',
    reason: 'mail_edit_invalid',
  });
});

test('it replaces the text of a reply, drops its HTML and marks it edited', () => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({ tool: 'gmail.reply', input: ctx.reply, mail: { text: 'Got it.' } }),
  ).toStrictEqual({
    status: 'edited',
    input: {
      message: 'k3x9m2p7qa.18c2f9e7a1b3d4c5',
      text: 'Got it.',
      connection: 'k3x9m2p7qa',
      edited: { subject: false, text: true },
    },
  });
});

test('it refuses an edit of the subject of a reply, even one that sends the text too', () => {
  const ctx = setupTest();

  expect(
    buildEditedMailInput({
      tool: 'gmail.reply',
      input: ctx.reply,
      mail: { subject: 'Re: new', text: 'Got it.' },
    }),
  ).toStrictEqual({ status: 'refused', reason: 'mail_reply_subject' });
});

test.each(['gmail.send_draft', 'gmail.label', 'calendar.create_event'])(
  'it takes no edit for %s',
  (tool) => {
    expect(buildEditedMailInput({ tool, input: {}, mail: { text: 'Hi.' } })).toStrictEqual({
      status: 'none',
    });
  },
);
