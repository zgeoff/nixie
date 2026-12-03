import { expect, test } from 'bun:test';
import { buildEditedResult } from './build-edited-result';

test('it gives the final subject and text of an edited send', () => {
  expect(
    buildEditedResult('gmail.send', {
      to: ['sam@example.org'],
      subject: 'Q3 revised',
      text: 'Hello Sam.',
      edited: true,
    }),
  ).toStrictEqual({ edited: { subject: 'Q3 revised', text: 'Hello Sam.' } });
});

test('it gives null for a send that was not edited', () => {
  expect(
    buildEditedResult('gmail.send', { to: ['sam@example.org'], subject: 'Q3', text: 'Hi.' }),
  ).toStrictEqual({ edited: null });
});

test('it gives the text of an edited reply and no subject, which the thread sets', () => {
  expect(
    buildEditedResult('gmail.reply', { message: 'k3x9m2p7qa.1', text: 'Got it.', edited: true }),
  ).toStrictEqual({ edited: { subject: null, text: 'Got it.' } });
});

test('it adds no field for a tool whose result has none', () => {
  expect(buildEditedResult('gmail.send_draft', { draft: 'k3x9m2p7qa.r-1' })).toBeNull();
});
