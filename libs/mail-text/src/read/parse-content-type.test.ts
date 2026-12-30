import { expect, test } from 'bun:test';
import { parseContentType } from './parse-content-type.ts';

test.each([
  ['a plain name', 'attachment; filename="board.png"', 'board.png'],
  [
    'a quoted name that holds a semicolon',
    'attachment; filename="receipt;nov.pdf"',
    'receipt;nov.pdf',
  ],
  ['an escaped quote', String.raw`attachment; filename="the \"board\".png"`, 'the "board".png'],
  ['an extended UTF-8 name', "attachment; filename*=UTF-8''caf%C3%A9.pdf", 'café.pdf'],
  [
    'an extended name that follows a plain one',
    'attachment; filename="cafe.pdf"; filename*=UTF-8\'\'caf%C3%A9.pdf',
    'café.pdf',
  ],
  [
    'an extended name split in the middle of a letter',
    "attachment; filename*0*=UTF-8''caf%C3; filename*1*=%A9%20menu.pdf",
    'café menu.pdf',
  ],
  [
    'a split name whose pieces come out of order',
    'attachment; filename*1="menu; "; filename*2="2027.pdf"; filename*0="Autumn "',
    'Autumn menu; 2027.pdf',
  ],
  [
    'a split name that is extended in part',
    'attachment; filename*0*=UTF-8\'\'caf%C3%A9; filename*1=" 100%25.pdf"',
    'café 100%25.pdf',
  ],
])('#parseContentType reads %s', (_name, header, expected) => {
  expect(parseContentType(header)).toStrictEqual({
    type: 'attachment',
    parameters: new Map([['filename', expected]]),
  });
});

test('#parseContentType reads the type in lower case', () => {
  const parsed = parseContentType('Text/HTML; charset=utf8');

  expect([parsed.type, parsed.parameters.get('charset')]).toStrictEqual(['text/html', 'utf8']);
});
