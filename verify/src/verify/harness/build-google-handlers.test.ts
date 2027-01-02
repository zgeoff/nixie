import { expect, onTestFinished, test } from 'bun:test';
import { startStandInGoogle } from '@heynixie/google/test-utils/stand-in-google';
import { buildGoogleHandlers } from './build-google-handlers.ts';

function setupTest() {
  const google = startStandInGoogle();

  onTestFinished(google.stop);

  return { google, handlers: buildGoogleHandlers({ google }) };
}

test('it delivers a mail to the account that the check names', async () => {
  const ctx = setupTest();

  const delivered = await ctx.handlers.deliverGmail({
    from: 'heron@marsh.example',
    subject: 'The tide',
    text: 'High water is at six.',
    account: 'moss@example.org',
  });

  expect({
    delivered,
    fern: ctx.google.gmail.open('fern@example.org').messages.size,
    moss: ctx.google.gmail.open('moss@example.org').messages.size,
  }).toStrictEqual({ delivered: { account: 'moss@example.org' }, fern: 0, moss: 1 });
});

test('it refuses a mail to an account that the stand-in does not know', () => {
  const ctx = setupTest();

  expect(() =>
    ctx.handlers.deliverGmail({
      from: 'heron@marsh.example',
      subject: 'The tide',
      text: 'High water is at six.',
      account: 'reed@example.org',
    }),
  ).toThrow('has no account reed@example.org, only fern@example.org, moss@example.org');
});

test('it ends the sign-in of the account that the check names', async () => {
  const ctx = setupTest();

  const ended = await ctx.handlers.endGoogleSignIn({ account: 'moss@example.org' });

  expect(ended).toStrictEqual({ account: 'moss@example.org' });
});

test('it refuses to end the sign-in of an account that the stand-in does not know', () => {
  const ctx = setupTest();

  expect(() => ctx.handlers.endGoogleSignIn({ account: 'reed@example.org' })).toThrow(
    'has no account reed@example.org, only fern@example.org, moss@example.org',
  );
});

test('it lists the mail that an account sent, and leaves out the mail that came', async () => {
  const ctx = setupTest();
  const mailbox = ctx.google.gmail.open('fern@example.org');

  mailbox.deliver({ subject: 'The tide' });

  mailbox.deliver({
    labels: ['SENT'],
    from: 'fern@example.org',
    to: ['heron@marsh.example'],
    cc: ['otter@marsh.example'],
    subject: 'Re: The tide',
    text: 'See you at six.',
    headers: [['References', '<tide-1@marsh.example>']],
  });

  const read = await ctx.handlers.gmailSent({});

  expect(read).toStrictEqual({
    sent: [
      {
        account: 'fern@example.org',
        to: ['heron@marsh.example', 'otter@marsh.example'],
        subject: 'Re: The tide',
        text: expect.stringContaining('See you at six.'),
        hasHTML: false,
        isReply: true,
      },
    ],
  });
});

test('it lists the events of a calendar, with a date alone for a whole day', async () => {
  const ctx = setupTest();

  ctx.google.calendar.seed('fern@example.org', {
    id: 'walk',
    summary: 'Marsh walk',
    start: '2027-03-04T09:00:00Z',
    end: '2027-03-04T10:00:00Z',
    attendees: [{ email: 'heron@marsh.example' }],
  });

  ctx.google.calendar.seed('moss@example.org', {
    id: 'fair',
    summary: 'Seed fair',
    start: '2027-03-06',
    end: '2027-03-07',
  });

  const read = await ctx.handlers.calendarWritten({});

  expect(read).toStrictEqual({
    events: [
      {
        account: 'fern@example.org',
        title: 'Marsh walk',
        start: '2027-03-04T09:00:00Z',
        end: '2027-03-04T10:00:00Z',
        status: 'confirmed',
        guests: ['heron@marsh.example'],
        emails: [],
      },
      {
        account: 'moss@example.org',
        title: 'Seed fair',
        start: '2027-03-06',
        end: '2027-03-07',
        status: 'confirmed',
        guests: [],
        emails: [],
      },
    ],
  });
});

test('it lists the files of a Drive with their words', async () => {
  const ctx = setupTest();

  ctx.google.drive.seed('fern@example.org', { name: 'Tide table', text: 'High water is at six.' });

  const read = await ctx.handlers.driveFiles({});

  expect(read).toStrictEqual({
    files: [
      {
        account: 'fern@example.org',
        name: 'Tide table',
        mimeType: 'text/plain',
        text: 'High water is at six.',
        isInTrash: false,
      },
    ],
  });
});

test('it refuses a read where nixie reaches the real Google', () => {
  const handlers = buildGoogleHandlers(null);

  expect(() => handlers.gmailSent({})).toThrow('this target reaches the real Google');
});

test('it stops the Google stand-in when the test ends', () => {
  const ctx = setupTest();
  const url = ctx.google.url;

  onTestFinished(async () => {
    await expect(fetch(url)).rejects.toMatchObject({
      code: expect.stringMatching(/^(?:ECONNREFUSED|ConnectionRefused)$/u),
    });
  });
});
