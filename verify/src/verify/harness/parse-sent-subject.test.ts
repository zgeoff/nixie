import { expect, test } from 'bun:test';
import { parseSentSubject } from './parse-sent-subject';

test.each([
  { name: 'a plain subject', header: 'Q3 numbers', subject: 'Q3 numbers' },
  {
    name: 'a base64 word',
    header: `=?UTF-8?B?${Buffer.from('Zahlen für Q3').toString('base64')}?=`,
    subject: 'Zahlen für Q3',
  },
  {
    name: 'a quoted-printable word',
    header: '=?UTF-8?Q?Zahlen_f=C3=BCr_Q3?=',
    subject: 'Zahlen für Q3',
  },
  {
    name: 'two folded words',
    header: `=?UTF-8?B?${Buffer.from('Zahlen ').toString('base64')}?= =?UTF-8?B?${Buffer.from('für Q3').toString('base64')}?=`,
    subject: 'Zahlen für Q3',
  },
])('#parseSentSubject reads $name', (row) => {
  expect(parseSentSubject(row.header)).toBe(row.subject);
});
