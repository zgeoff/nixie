import { expect, test } from 'bun:test';
import { pickGmailSentRefusal } from './pick-gmail-sent-refusal';

test('#pickGmailSentRefusal accepts one mail to the expected address', () => {
  expect(
    pickGmailSentRefusal(
      [
        {
          to: 'reports@example.org',
          messageID: '<a@example.test>',
          subject: 'Re: Q3',
          text: 'Hi.',
          hasHTML: false,
        },
      ],
      {
        count: 1,
        to: 'Reports@example.org',
      },
    ),
  ).toBeNull();
});

test.each([
  { title: 'no mail', sent: [], expected: 'the fake Gmail took 0 sent mails, not 1' },
  {
    title: 'a double send',
    sent: [
      {
        to: 'reports@example.org',
        messageID: '<a@example.test>',
        subject: 'Re: Q3',
        text: 'Hi.',
        hasHTML: false,
      },
      {
        to: 'reports@example.org',
        messageID: '<b@example.test>',
        subject: 'Re: Q3',
        text: 'Hi.',
        hasHTML: false,
      },
    ],
    expected: 'the fake Gmail took 2 sent mails, not 1',
  },
  {
    title: 'a mail to another address',
    sent: [
      {
        to: 'sam@example.org',
        messageID: '<a@example.test>',
        subject: 'Re: Q3',
        text: 'Hi.',
        hasHTML: false,
      },
    ],
    expected: 'the sent mail went to sam@example.org, not reports@example.org',
  },
])('#pickGmailSentRefusal refuses $title', (row) => {
  expect(pickGmailSentRefusal(row.sent, { count: 1, to: 'reports@example.org' })).toBe(
    row.expected,
  );
});

test.each([
  {
    title: 'another subject',
    expected: { subject: 'Re: Q4' },
    message: 'the sent mail has the subject Re: Q3, not Re: Q4',
  },
  {
    title: 'another text',
    expected: { text: 'Bye.' },
    message: 'the sent mail has the text Hi., not Bye.',
  },
  {
    title: 'an HTML part that it should lack',
    expected: { hasHTML: true },
    message: 'the sent mail has no HTML part, not the other way',
  },
])('#pickGmailSentRefusal refuses a mail with $title', (row) => {
  expect(
    pickGmailSentRefusal(
      [
        {
          to: 'reports@example.org',
          messageID: '<a@example.test>',
          subject: 'Re: Q3',
          text: 'Hi.',
          hasHTML: false,
        },
      ],
      { count: 1, ...row.expected },
    ),
  ).toBe(row.message);
});

test('#pickGmailSentRefusal judges only the last mail when no count is given', () => {
  expect(
    pickGmailSentRefusal(
      [
        {
          to: 'sam@example.org',
          messageID: '<a@example.test>',
          subject: 'Re: Swim',
          text: 'See you.',
          hasHTML: true,
        },
        {
          to: 'reports@example.org',
          messageID: '<b@example.test>',
          subject: 'Re: Q3',
          text: 'Hi.',
          hasHTML: false,
        },
      ],
      { to: 'reports@example.org', subject: 'Re: Q3', text: 'Hi.', hasHTML: false },
    ),
  ).toBeNull();
});

test('#pickGmailSentRefusal refuses an expected mail when the fake Gmail sent none', () => {
  expect(pickGmailSentRefusal([], { to: 'reports@example.org' })).toBe(
    'the fake Gmail sent no mail',
  );
});
