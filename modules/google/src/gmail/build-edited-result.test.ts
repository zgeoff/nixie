import { expect, test } from 'bun:test';
import { buildEditedResult } from './build-edited-result';

test('it gives the subject and the text that the user wrote on a send', () => {
  expect(
    buildEditedResult(
      'gmail.send',
      {
        to: ['sam@example.org'],
        subject: 'Q3 revised',
        text: 'Hello Sam.',
        edited: { subject: true, text: true },
      },
      'Q3 revised',
    ),
  ).toStrictEqual({ edited: { subject: 'Q3 revised', text: 'Hello Sam.' } });
});

test.each([
  {
    name: 'the text alone',
    edited: { subject: false, text: true },
    expected: { subject: null, text: 'Hello Sam.' },
  },
  {
    name: 'the subject alone',
    edited: { subject: true, text: false },
    expected: { subject: 'Q3 revised', text: null },
  },
])(
  'it gives null for the part of a send that the user left as it was, with $name edited',
  (row) => {
    expect(
      buildEditedResult(
        'gmail.send',
        {
          to: ['sam@example.org'],
          subject: 'Q3 revised',
          text: 'Hello Sam.',
          edited: row.edited,
        },
        'Q3 revised',
      ),
    ).toStrictEqual({ edited: row.expected });
  },
);

test('it gives null for a send that was not edited', () => {
  expect(
    buildEditedResult('gmail.send', { to: ['sam@example.org'], subject: 'Q3', text: 'Hi.' }, 'Q3'),
  ).toStrictEqual({ edited: null });
});

test('it gives the text of an edited reply and the subject it went out with, which the user cannot write', () => {
  expect(
    buildEditedResult(
      'gmail.reply',
      {
        message: 'k3x9m2p7qa.1',
        text: 'Got it.',
        edited: { subject: false, text: true },
      },
      'Re: Q3',
    ),
  ).toStrictEqual({ edited: { subject: 'Re: Q3', text: 'Got it.' } });
});

test('it adds no field for a tool whose result has none', () => {
  expect(buildEditedResult('gmail.send_draft', { draft: 'k3x9m2p7qa.r-1' }, 'Q3')).toBeNull();
});
